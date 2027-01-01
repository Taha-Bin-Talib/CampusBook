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

The heart of CampusBook is `bookingd`, a booking engine written in C++17 that runs on Linux as a daemon (a program that keeps running in the background). The REST API sends it every booking, cancellation and availability question, and the core alone decides who gets each slot. The database only records what the core decided.

```mermaid
flowchart LR
  API["Express API<br/>(core/client.js)"] -- "one JSON request per line<br/>/tmp/campusbook.sock" --> ACC
  subgraph bookingd["bookingd (one process)"]
    direction LR
    ACC["Accept loop<br/>poll() every 250 ms"] -- "submit(fd)<br/>blocks when full" --> Q[("Bounded queue<br/>1024 connections<br/>mutex + 2 condition variables")]
    Q --> W1["Worker 1"]
    Q --> W2["Worker 2"]
    Q --> WN["Worker N<br/>(--workers, default 4)"]
    W1 & W2 & WN --> P["Protocol<br/>parse, validate, reply"]
    P --> S["Store<br/>one mutex per lab / pool<br/>units used per 30-min slot<br/>FIFO waitlist per resource"]
    S --> B["Banker's check<br/>isSafe() per slot"]
  end
  SIG["SIGINT / SIGTERM"] -. "sets an atomic flag" .-> ACC
```

**What happens to one booking**

1. The API opens a connection to the Unix socket and writes one line, for example `{"op":"BOOK","bookingId":42,"groupId":"7","slotStart":17674,"slotEnd":17676,"items":[{"resourceId":1,"units":1}],"waitlist":true}`. That is SST Lab 1 on Mon 4 Jan 2027, 10:00–11:00 Pakistan time: a slot is a 30-minute step counted from 1 Jan 2026 00:00 UTC.
2. The accept loop hands the connection to the thread pool. A worker reads lines until the client closes (or stays idle for 30 seconds) and answers each one with one JSON line.
3. For `BOOK`, the store locks every resource the request touches, **in ascending ID order**. It checks every slot (all or nothing), runs the Banker's check for equipment, then books it, refuses it with a reason, or puts it on the waitlist. It unlocks, and the worker sends the reply.

**The OS ideas, and where they are in the code**

| Idea | What the core does | Code |
|---|---|---|
| Sockets (IPC) | `socket`, `bind`, `listen(SOMAXCONN)`, `accept` on a Unix domain socket. A stale socket file is removed at start. `send` uses `MSG_NOSIGNAL`, so a client that disappears cannot kill the process. | `src/server.cpp` |
| Producer–consumer | One accept thread produces connections. N worker threads consume them from a bounded queue built from a mutex and two condition variables (`notEmpty`, `notFull`). When the queue is full, the producer waits instead of using more memory. | `src/thread_pool.cpp` |
| Mutual exclusion | Each lab and equipment pool has its own `std::mutex`, so bookings for different resources never wait for each other. A separate small mutex guards only the booking records and is never held while slots are checked. | `src/store.cpp` |
| Deadlock prevention | Of the four deadlock conditions, the core breaks **circular wait**: every thread locks resources in the same order (ascending ID), so no cycle of waiting threads can form. An equipment booking locks every equipment pool, because the Banker's check reads all of them. | `Store::lockSet` |
| Deadlock avoidance (Banker's algorithm) | Each equipment pool is a resource type and each group is a process. `Max` comes from `CLAIM` (or equals what the group holds). Before granting equipment, the core checks every slot with the textbook safety algorithm (Work, Finish, Need ≤ Work) and refuses with `UNSAFE_STATE` if any slot would become unsafe. Asking past your claim is `EXCEEDS_CLAIM`. | `src/bankers.cpp` |
| Waiting without busy-waiting | With `"waitlist": true`, a request refused because the slot is full (or unsafe) joins a first-come, first-served queue (`std::deque`) on its first resource. `CANCEL` then locks every resource in ID order, frees the booking, and books the oldest waiters that now fit. Their IDs come back in `promoted`. | `Store::cancel`, `Store::promoteWaiters` |
| Readers–writer lock | `LOAD` (the full state sent by the API at startup) takes a `std::shared_mutex` exclusively. Every other operation takes it shared, so normal requests run in parallel and never see a half-loaded state. | `src/protocol.cpp` |
| Signals | `sigaction` installs a handler for SIGINT and SIGTERM that only sets a lock-free `std::atomic<int>` flag. The accept loop wakes from `poll()` at least every 250 ms, sees the flag, stops accepting, lets the workers finish, closes the socket and removes its file. SIGPIPE is ignored. | `src/server.cpp` |
| Recovery | The core keeps its state in memory. When the API starts (or the core restarts), `sync.js` sends `LOAD` with every active booking, then the saved claims, then the waitlist in its original order. | `backend/src/core/sync.js` |

**The protocol.** One JSON object per line, in both directions:

| Op | Does |
|---|---|
| `PING` | Health check; replies `PONG` |
| `LOAD` | Replaces all resources and bookings (startup only) |
| `BOOK` | Books all items for the slot range, or refuses with a reason, or waitlists |
| `CANCEL` | Frees a booking (or takes it off the waitlist); returns `promoted` |
| `CLAIM` | Declares a group's maximum equipment need (Banker's `Max`) |
| `QUERY` | Units free per slot for one resource |
| `STATS` | Request, booked, refused and waitlisted counts |

Refusal reasons are `SLOT_TAKEN`, `INSUFFICIENT_UNITS`, `UNSAFE_STATE`, `EXCEEDS_CLAIM`, `INVALID_RANGE` and `DUPLICATE_BOOKING_ID`. The web app turns them into plain sentences.

**Seeing the race.** `bookingd --no-locks` turns every lock off and adds a 100 µs gap between checking a slot and taking it, which makes the race from a textbook visible. On the same machine, 500 concurrent requests for 20 slots gave:

| Mode | Booked | Double-booked slots |
|---|---|---|
| `--no-locks` | 62 | 17 |
| Locks on | 20 | 0 |

*(Measured locally on 1 Jan 2027 with `node scripts/loadtest.js --requests 500 --slots 20`. The numbers from the deployed server are in [Results](#results).)* The core's 49 tests also run under ThreadSanitizer (`make -C core tsan`) with no data races reported. The step-by-step demo is in [docs/demo/under-the-hood.md](docs/demo/under-the-hood.md).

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

The live app has three parts: the **frontend on Vercel**, the **API and `bookingd` on one Render web service** (they talk over a Unix socket, so they must run on the same machine) and **Render Postgres**.

### Backend and core (Render)

The easiest way is the Blueprint in `render.yaml`: in Render choose **New → Blueprint**, pick this repository, and fill in the three values it asks for (`FRONTEND_ORIGIN`, `SEED_ADMIN_PASSWORD`, `SEED_DEMO_PASSWORD`). Or create a **Web Service** by hand with:

| Setting | Value |
|---|---|
| Runtime | Node |
| Build command | `make -C core bookingd && cd backend && npm ci --include=dev && npx prisma generate` |
| Start command | `bash deploy/start.sh` |
| Health check path | `/api/health` |
| Environment | `DATABASE_URL` (Render Postgres *internal* URL), `JWT_SECRET` (long random text), `FRONTEND_ORIGIN` (the Vercel address, no trailing slash), `NODE_VERSION=20` |

`deploy/start.sh` starts `bookingd`, waits up to 10 seconds for its socket, runs `prisma migrate deploy`, then starts the API. If either process stops, it stops the other and exits with an error so Render restarts the service; the API never runs against a dead core.

**Seed the live database once** (creates the labs, equipment, the admin and the demo account): open the service's **Shell** tab in Render and run `cd backend && npx prisma db seed`.

### Frontend (Vercel)

Import the repository in Vercel, set **Root Directory** to `frontend`, and add the environment variable `NEXT_PUBLIC_API_URL` = the Render address (for example `https://campusbook-api.onrender.com`, no trailing slash). Vercel then deploys every push to `main`. After the first deploy, copy the Vercel address into Render's `FRONTEND_ORIGIN`, or the browser will block the API calls (CORS).

### Free-plan limits

- Render's free web service sleeps after 15 minutes without traffic, so the first request after that can take about a minute. Open the site a few minutes before a demo.
- Render's free Postgres database expires after 30 days. Back it up or recreate and re-seed it before the final demo.

## Tech stack

- **Frontend:** Next.js (React)
- **Backend:** Node.js, Express, Zod, JWT, bcrypt
- **Database:** PostgreSQL, Prisma
- **OS core:** C++17, g++, pthreads, POSIX sockets, Makefile, [nlohmann/json](https://github.com/nlohmann/json) and [doctest](https://github.com/doctest/doctest) (single-header libraries)
- **Hosting:** Vercel, Render
- **CI:** GitHub Actions (build, unit tests, ThreadSanitizer, API tests on every pull request)

## AI usage

| Tool | Purpose | Verification |
|---|---|---|
| ChatGPT | Implementation guidance, debugging, and test suggestions for the booking API, admin approval, and booking pages | Changes were reviewed and checked with backend tests and lint, plus frontend lint and production build. |

## Team

| Name | Owns | GitHub |
|---|---|---|
| Taha Bin Talib | Socket server and protocol, Banker's algorithm, waitlist | [@Taha-Bin-Talib](https://github.com/Taha-Bin-Talib) |
| Rija Jabbar | Thread pool, CI and tests, backend skeleton, resources, calendar | [@Rija-Jabbar](https://github.com/Rija-Jabbar) |
| Talha Irfan | Resource store and locking, auth, deployment | [@talhairfan17](https://github.com/talhairfan17) |
| Duaa Ghafoor | Config and load test, bookings API, admin pages | [@duaa-44](https://github.com/duaa-44) |



Every line in this repository has been reviewed by the team, and each member can explain the code under their name.

## Licence

MIT. See [LICENSE](LICENSE).
