# Proposal - CampusBook (Team NN, Section X)

**Project:** P7 · CampusBook, from the catalogue · Operating Systems Lab (CC323L), Fall 2026

**Members:**

| Name | Roll no. | GitHub |
|---|---|---|
| Taha Bin Talib | F20242661097 | @Taha-Bin-Talib |
| Talha Irfan | F20242661096 | @talhairfan17 |
| Rija Jabbar | F20242661053 | @Rija-Jabbar |
| Duaa Ghafoor | F20242661092 | @duaa44 |

## Problem and users

The target users are students and lab attendants in UMT's School of Systems and Technology. Before project deadlines, many groups want the same labs, projectors and hardware kits at once. Booking goes through WhatsApp and a paper register, so slots get double-booked and attendants spend time resolving clashes. CampusBook gives them one place to book, and its C++ engine guarantees that a slot is never granted twice, even under hundreds of simultaneous requests.

## What makes ours different

- **Group bundles:** a group books a lab plus equipment (e.g. Lab 3, 1 projector, 4 Arduino kits) in one request that is granted fully or not at all.
- **Self-filling waitlist:** when someone cancels, the engine gives the slot to the next person waiting.
- **UMT workflow:** attendants approve bookings for restricted labs, and usage history traces damaged equipment.

## OS core

`bookingd` is a C++17 daemon on Linux, built with a Makefile.

**System calls:** `socket(AF_UNIX)`, `bind`, `listen`, `accept`, `recv`/`send`, `close`, `unlink`; `sigaction` for clean shutdown on SIGTERM/SIGINT and to ignore SIGPIPE; `pthread_create`, `pthread_mutex_*`, `pthread_cond_*` (via `std::thread`/`std::mutex`); `clock_gettime` for request latency.

**Algorithms and data structures:**
- **Thread pool:** an accept thread pushes client sockets into a bounded queue (mutex + two condition variables) that N worker threads consume.
- **One mutex per resource;** a multi-resource request locks resource IDs in ascending order, so circular wait and deadlock cannot occur.
- **Banker's algorithm:** per time slot, `Available`, `Max` and `Allocation` matrices per equipment type; a request is granted only if the resulting state is safe, otherwise it is waitlisted.
- Hash map of resources (mutex + bitmap of 30-minute slots), FIFO waitlist per slot.
- A `--no-locks` flag disables locking to show double bookings at the final demo.

**Communication: daemon on a Unix domain socket** (newline-delimited JSON). The engine must keep slot tables, locks and waitlists in memory across many concurrent requests, which a per-request child process cannot do. Confirmed bookings are also stored in PostgreSQL, and `bookingd` rebuilds its state from them on restart.

## Architecture

```mermaid
flowchart LR
  U[Browser] -->|HTTPS| FE[Next.js on Vercel]
  FE -->|REST + JWT| BE[Express on Render]
  BE -->|JSON over Unix socket| CORE[bookingd C++ daemon]
  BE -->|SQL| DB[(Render Postgres)]
```

The browser never talks to `bookingd` directly. The backend and core run in one Render web service: the build step compiles the core with `make`, and the start command launches `bookingd`, then the API. Locally, a `dev.sh` script starts all parts.

## Stack and hosting

| Layer | Choice | Reason |
|---|---|---|
| Frontend | Next.js (React) on **Vercel** (free) | Accepted choice; responsive pages, auto-deploys from main |
| Backend + core | Node.js + Express, Zod, JWT on **Render** (free, Node runtime) | Render can keep the C++ daemon running beside the API; Vercel cannot |
| Database | PostgreSQL + Prisma migrations on **Render Postgres** | Related tables; migrations and seed data in the repo |
| OS core | C++17, g++, pthreads, POSIX sockets, Makefile | Required; `nlohmann/json` (single header) credited |
| CI | GitHub Actions | Builds and tests the core and API on every PR |

Hosting on Vercel and Render instead of Docker was approved by the instructor.

## Risks
1. **Race or deadlock bugs in the core.** **Fallback:** ThreadSanitizer and valgrind in CI; single-resource booking first, Banker's after; the 500-request load script runs in CI.
