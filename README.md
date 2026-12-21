# CampusBook

Lab and equipment booking for students and lab attendants at UMT's School of Systems and Technology, built so that the same slot is never booked twice, even when hundreds of people book at the same moment.

> Semester project for the Operating Systems Lab (CC323L), Fall 2026, UMT Lahore. Catalogue project P7.

---

## Features

- **Resource calendar.** A week view of free and booked slots for every lab, projector and hardware kit.
- **Group bundles.** A group books a lab plus equipment (for example, Lab 3 + 1 projector + 4 Arduino kits) in one request, which is granted fully or not at all.
- **Waitlist that fills itself.** If a slot is full you can join its waitlist; when someone cancels, the slot goes to the next person automatically.
- **Admin approval.** Lab attendants approve or reject bookings for restricted labs.
- **Booking history.** Filter by resource, user or date to see who used what and when, and export it to CSV.
- **UMT sign-in.** Accounts use `@umt.edu.pk` email addresses.

## How the OS core works

The heart of CampusBook is `bookingd`, a booking engine written in C++17 that runs on Linux as a daemon (a program that keeps running in the background). The web backend sends it every booking request, and it decides who gets each slot.

```
 Express API ──JSON over Unix socket──▶ accept thread ──▶ bounded job queue ──▶ worker threads (N)
                                                                                  │
                                       per-resource mutexes (locked in ID order) ◀┘
                                       Banker's safety check per time slot
                                       slot bitmaps + FIFO waitlists
```

- **Unix domain socket.** `bookingd` listens on `/tmp/campusbook.sock` using `socket`, `bind`, `listen` and `accept`. Messages are newline-delimited JSON: `BOOK`, `CANCEL`, `QUERY` and `PING`.
- **Thread pool.** One thread accepts connections and puts them into a bounded queue built from a mutex and two condition variables (a producer-consumer queue). N worker threads take requests from it.
- **One lock per resource.** Each lab and piece of equipment has its own mutex, so bookings for different resources never wait for each other.
- **Deadlock prevention.** A request for several resources locks them in ascending ID order. Every thread uses the same order, so no circular wait can form.
- **Banker's algorithm.** For each time slot the engine tracks the `Available`, `Max` and `Allocation` matrices per equipment type. A request is granted only if the system stays in a safe state; otherwise it goes on the waitlist.
- **Signals.** `sigaction` handles SIGTERM and SIGINT for a clean shutdown (closing the socket and removing its file) and ignores SIGPIPE.
- **Recovery.** Confirmed bookings are stored in PostgreSQL, and when `bookingd` restarts it rebuilds its state from them.
- **Demo switch.** `--no-locks` turns locking off, so the double-booking problem can be shown side by side with the fix.

## Architecture

![Architecture](docs/screenshots/architecture.png)

| Layer | What it does | Where it runs |
|---|---|---|
| Frontend | Next.js pages: calendar, booking, my bookings, admin | Vercel |
| Backend | Express REST API: auth, validation, talks to the core and the database | Render web service |
| OS core | `bookingd` C++ daemon, reached over a Unix socket | Same Render service as the backend |
| Database | PostgreSQL: users, resources, bookings, waitlist | Render Postgres |

The browser never talks to the core directly. Every request goes through the REST API.

## Results

*(Filled in after the final demo with numbers measured on the deployed server.)*

500 simultaneous requests for the same 20 slots:

| Mode | Successful bookings | Double bookings | p50 latency | p95 latency |
|---|---|---|---|---|
| `--no-locks` | – | – | – | – |
| Locks on | 20 | 0 | – | – |

## Run it locally

You need **Linux or WSL**, **g++** (C++17), **make**, **Node.js 20+** and **PostgreSQL 15+**.

```bash
git clone https://github.com/Taha-Bin-Talib/CampusBook
cd campusbook

# 1. Build and start the OS core
cd core
make
./bookingd --workers 4 &
cd ..

# 2. Start the backend
cd backend
cp .env.example .env        # then set DATABASE_URL and JWT_SECRET
npm install
npx prisma migrate dev
npx prisma db seed
npm run dev                 # http://localhost:4000
cd ..

# 3. Start the frontend
cd frontend
cp .env.example .env.local  # set NEXT_PUBLIC_API_URL=http://localhost:4000
npm install
npm run dev                 # http://localhost:3000
```

Or run `./dev.sh` from the project root to do all three steps.

**Run the tests and the load test:**

```bash
make -C core test                             # unit tests for the core
npm --prefix backend test                     # API tests
node scripts/loadtest.js --requests 500 --slots 20
```

**Demo account:** `demo@umt.edu.pk` / *(password shared with the instructor)*

## Deployment

- **Frontend:** Vercel, deploying automatically from `main` (root directory `frontend`).
- **Backend and core:** a Render web service (Node runtime).
  - Build command: `make -C core && npm --prefix backend install && npx --prefix backend prisma migrate deploy`
  - Start command: `./core/bookingd --workers 4 & npm --prefix backend start`
- **Database:** Render Postgres, connected through `DATABASE_URL`.

Render's free plan sleeps after 15 minutes without traffic, so the first request after that can take about a minute.

## Tech stack

- **Frontend:** Next.js (React)
- **Backend:** Node.js, Express, Zod, JWT, bcrypt
- **Database:** PostgreSQL, Prisma
- **OS core:** C++17, g++, pthreads, POSIX sockets, Makefile, [nlohmann/json](https://github.com/nlohmann/json) and [doctest](https://github.com/doctest/doctest) (single-header libraries)
- **Hosting:** Vercel, Render
- **CI:** GitHub Actions (build, unit tests, ThreadSanitizer, API tests on every pull request)

## Team

| Name | Owns | GitHub |
|---|---|---|
| Taha Bin Talib | Socket server and protocol, Banker's algorithm, waitlist | [@Taha-Bin-Talib](https://github.com/Taha-Bin-Talib) |
| Rija Jabbar | Thread pool, CI and tests, backend skeleton, resources, calendar | [@Rija-Jabbar](https://github.com/Rija-Jabbar) |
| Talha Irfan | Resource store and locking, auth, deployment | [@talhairfan17](https://github.com/talhairfan17) |
| Duaa Ghafoor | Config and load test, bookings API, admin pages | [@duaa-44](https://github.com/duaa-44) |

## AI usage

| Task | Member | Tool | Used for |
|---|---|---|---|
| 1.4 Socket server, protocol and `bookctl` | Taha Bin Talib | Claude | Wrote the code and tests; reviewed and understood by the member |
| 1.3 / 1.5 fixes (refusal reasons, `--no-locks` safety, load test order) | Taha Bin Talib | Claude | Found and fixed while integrating 1.4; reviewed by the file owners |
| 2.2 Auth middleware, wiring and CI backend job | Talha Irfan | Claude | Completed the missing middleware and connected the routes; reviewed and understood by the member |
| *(add a row for every task where AI was used)* | | | |

Every line in this repository has been reviewed by the team, and each member can explain the code under their name.

## Licence

MIT. See [LICENSE](LICENSE).
