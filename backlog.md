# CampusBook - Product Backlog

Each story is also an issue on the GitHub Projects board. Estimates use 1, 2, 3, 5 or 8 points.

---

### #1 Booking daemon accepts requests (Sprint 1)
As a backend developer, I want `bookingd` to listen on a Unix socket and answer JSON requests, so that the API can book slots through the C++ core.
- [ ] `bookingd` creates `/tmp/campusbook.sock`, removing a stale socket file first
- [ ] Handles `BOOK`, `CANCEL`, `QUERY` and `PING` messages, one JSON object per line
- [ ] Malformed JSON gets an error reply and does not crash the daemon
- [ ] SIGTERM or SIGINT closes the socket, removes the socket file and exits cleanly

Estimate: 5 points · Owner: Saad Inam

### #2 Thread pool for concurrent requests (Sprint 1)
As a student booking near a deadline, I want my request handled immediately even when many others are booking, so that the system does not freeze.
- [ ] One accept thread plus N worker threads (N set by a command-line flag)
- [ ] Bounded queue built from a mutex and condition variables, with no busy waiting
- [ ] `ps -T` shows the worker threads during the demo
- [ ] Valgrind reports no leaks after 1,000 requests

Estimate: 5 points · Owner: Member 2

### #3 No double booking of a slot (Sprint 1)
As a lab attendant, I want each slot granted to only one group, so that two groups never arrive at the same lab.
- [ ] Each resource has its own mutex
- [ ] A multi-resource request locks resource IDs in ascending order
- [ ] A request needing several resources is granted in full or not at all
- [ ] A unit test with 50 threads booking the same slot ends with exactly one success

Estimate: 5 points · Owner: Member 3

### #4 Prove correctness under load (Sprint 1)
As the team, we want a script that fires 500 simultaneous requests at 20 slots, so that we can measure double bookings with locks off and on.
- [ ] Script reports successes, rejections and double bookings
- [ ] `--no-locks` run shows double bookings greater than 0
- [ ] Run with locks on shows 0 double bookings and exactly 20 successes
- [ ] Script prints latency figures (p50 and p95)

Estimate: 3 points · Owner: Member 4

### #5 Build and CI (Sprint 1)
As a team member, I want the core built and tested on every pull request, so that broken code never reaches main.
- [ ] `make` builds `bookingd`, and `make test` runs the unit tests
- [ ] GitHub Actions runs build and tests on every PR
- [ ] A separate CI job builds with `-fsanitize=thread`

Estimate: 2 points · Owner: Member 2

### #6 Banker's algorithm for equipment (Sprint 2)
As a lab attendant, I want equipment requests granted only when the system stays in a safe state, so that groups never block each other holding partial kits.
- [ ] Available, Max and Allocation matrices kept per time slot for each equipment type
- [ ] A request that would leave an unsafe state is refused, or waitlisted if the user chose that
- [ ] Unit test reproduces a textbook unsafe case and it is refused

Estimate: 8 points · Owner: Saad Inam

### #7 Sign up and log in (Sprint 2)
As a student, I want to sign in with my UMT email, so that my bookings are tied to me.
- [ ] Only `@umt.edu.pk` emails are accepted, and passwords are hashed with bcrypt
- [ ] Login returns a JWT; protected routes return 401 without one
- [ ] Wrong password shows a clear error message, not a server error

Estimate: 3 points · Owner: Member 3

### #8 Book a lab and equipment (Sprint 2)
As a project group leader, I want to book a lab plus equipment in one request, so that my group has everything for the session.
- [ ] `POST /api/bookings` validates input with Zod and calls `bookingd`
- [ ] Confirmed booking is saved to PostgreSQL and returned as JSON
- [ ] If the core is down or slow (timeout 3 s), the API returns 503 and does not hang

Estimate: 5 points · Owner: Member 4

### #9 Resource calendar (Sprint 3)
As a student, I want a calendar showing free and booked slots for each lab and item, so that I can pick a free time quickly.
- [ ] Week view per resource, with free and booked slots in clearly different colours
- [ ] Loading, empty and error states shown
- [ ] Usable on a phone screen (360 px wide)

Estimate: 5 points · Owner: Member 2

### #10 Cancel a booking (Sprint 3)
As a student, I want to cancel a booking I no longer need, so that someone else can use the slot.
- [ ] Only the owner or an admin can cancel
- [ ] Cancelling frees the slot in `bookingd` and marks the booking cancelled in the database
- [ ] Calendar updates without a page reload

Estimate: 2 points · Owner: Member 3

### #11 Waitlist with automatic promotion (Sprint 3)
As a student, I want to join a waitlist for a full slot, so that I get it automatically if someone cancels.
- [ ] FIFO waitlist per slot inside `bookingd`
- [ ] On cancellation, the first waiting request that can now be granted is booked
- [ ] The promoted student sees the booking in "My bookings"

Estimate: 5 points · Owner: Saad Inam

### #12 Admin approval for restricted labs (Sprint 3)
As a lab attendant, I want to approve or reject bookings for restricted labs, so that only authorised groups use them.
- [ ] Bookings in restricted labs start as "Pending" and hold the slot
- [ ] Admin dashboard lists pending requests with Approve and Reject buttons
- [ ] Rejecting a booking releases the slot and records a reason

Estimate: 3 points · Owner: Member 4

### #13 Booking history (Sprint 3)
As a lab attendant, I want to see who used each item and when, so that I can trace damaged equipment.
- [ ] History page that can be filtered by resource, user and date range
- [ ] Export to CSV

Estimate: 2 points · Owner: Member 2

### #14 Deployment on Vercel and Render (Sprint 3 to 4)
As the instructor, I want to open a live URL and run the project from the README, so that I can evaluate the product.
- [ ] Frontend is live on Vercel, and the backend with `bookingd` is live on Render (the build runs `make` for the core)
- [ ] Render Postgres is connected; migrations and seed data run on deploy
- [ ] README lists the local setup steps, and `dev.sh` starts the core, backend and frontend
- [ ] A demo account works, and the README lists its credentials

Estimate: 5 points · Owner: Member 3

### #15 Deadlock detection graph (Stretch, after Week 3 review)
As an admin, I want to see a resource allocation graph, so that I can understand why requests are waiting.
- [ ] `bookingd` exports the wait-for graph as JSON
- [ ] Admin panel draws the graph and highlights any cycle

Estimate: 5 points · Owner: Unassigned
