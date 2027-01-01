# Demo: under the hood (about 2½ minutes)

The OS-core part of the 8-minute final demo (problem, product, OS core). Presented by Taha Bin Talib. Run it on Linux or WSL from the repository root, in one terminal with a large font. Every output below was copied from a real run on 1 Jan 2027.

Before the demo:

```bash
make -C core bookingd bookctl
pkill bookingd; rm -f /tmp/demo-*.sock
```

Keep `docs/screenshots/core-architecture.png` on screen while you talk through step 1.

---

## 1. What runs inside (20 s)

Show the diagram and say it in one breath:

> The API writes one JSON line per request to a Unix socket. One accept thread hands each connection to a bounded queue, and four worker threads take them off. That's producer–consumer with a mutex and two condition variables. Every lab and equipment pool has its own lock, and the locks are always taken in ascending ID order. That breaks circular wait, so the core can't deadlock.

## 2. The race, and the fix (60 s)

Start two copies of the core, one with the locks turned off:

```bash
./core/bookingd --socket /tmp/demo-locks.sock   --workers 4 &
./core/bookingd --socket /tmp/demo-nolocks.sock --workers 4 --no-locks &
```

Fire 500 requests at once for 20 slots, first without locks:

```bash
node scripts/loadtest.js --socket /tmp/demo-nolocks.sock --requests 500 --slots 20
```

```
BOOKED: 62
REFUSED: 438
Double-booked slots: 17
```

> Only 20 slots exist, but 62 bookings got through and 17 slots went to two groups. Two threads both checked "is it free?" before either marked it taken. That's the classic race condition.

Now with locks:

```bash
node scripts/loadtest.js --socket /tmp/demo-locks.sock --requests 500 --slots 20
```

```
BOOKED: 20
REFUSED: 480
Double-booked slots: 0
Latency p50: 65.86 ms
```

> Exactly 20, with zero doubles. Checking and taking now happen under the same per-resource lock, so the check and the update can't be split.

(Your numbers for `--no-locks` will differ a little from run to run; that is the point of a race. Locks on is always 20 and 0.)

## 3. Deadlock avoidance: the Banker's algorithm (45 s)

```bash
./core/bookctl --socket /tmp/demo-locks.sock < core/samples/bankers.jsonl
```

What to point at in the replies:

| Request | Reply | Why |
|---|---|---|
| 10 Arduino kits; groups g1 and g2 each `CLAIM` a maximum of 8 | `CLAIMED` | Their Max |
| g1 takes 4 | `BOOKED` | 6 left; g1 needs 4 more, fits, safe |
| g1 asks for 5 more | `EXCEEDS_CLAIM` | 4 + 5 is past its claim of 8 |
| g2 takes 3 | `UNSAFE_STATE` | 3 would be left, but g1 needs 4 and g2 needs 5: nobody could finish |
| g2 takes 2 | `BOOKED` | 4 left; g1 can finish and give its kits back, so the order g1 then g2 is safe |

> There are enough kits right now, but granting 3 could lead to a state where both groups wait for ever. The core refuses it before that happens. That's avoidance, not detection.

## 4. The waitlist (20 s)

```bash
./core/bookctl --socket /tmp/demo-locks.sock < core/samples/waitlist.jsonl
```

```
{"bookingId":2,"status":"WAITLISTED"}
{"bookingId":3,"status":"WAITLISTED"}
{"bookingId":1,"promoted":[2],"status":"CANCELLED"}
{"bookingId":2,"promoted":[3],"status":"CANCELLED"}
```

> B and C wait in a first-come, first-served queue. When A cancels, the core books B under the same locks, and when B cancels, C. No thread spins or polls. The web app shows it as "Booked" on B's My bookings page.

## 5. Signals and a clean shutdown (15 s)

```bash
kill -TERM %1 ; sleep 1 ; ls /tmp/demo-locks.sock
```

```
bookingd: shutting down
ls: cannot access '/tmp/demo-locks.sock': No such file or directory
```

> The SIGTERM handler only sets an atomic flag. The accept loop wakes from poll() within 250 ms, stops taking connections, lets the workers finish, and removes the socket file. Render sends SIGTERM on every redeploy, and deploy/start.sh passes it on.

## 6. Proof it has no data races (optional, if asked)

```bash
make -C core tsan
```

```
[doctest] test cases: 49 | 49 passed | 0 failed
```

> The whole test suite, including 40 threads waiting and cancelling at once, runs under ThreadSanitizer with no race reported.

Clean up: `pkill bookingd`.

---

## Likely questions and short answers

- **Why a Unix socket and not HTTP to the core?** Both processes are on the same machine. A Unix socket is a file-system name with no network stack, it's fast, and only local processes can reach it.
- **Why a thread pool instead of a thread per connection?** It caps the number of threads. The bounded queue gives back-pressure: when it's full the accept loop waits instead of using more memory.
- **Why lock all equipment pools for an equipment booking?** The Banker's check reads every pool's Allocation, so it must see one consistent state.
- **Which deadlock condition do you break?** Circular wait, with one global lock order (ascending resource ID). The Banker's algorithm separately avoids the resource-level deadlock between groups.
- **What if the core crashes?** `deploy/start.sh` stops the API and exits, so Render restarts both. On start the API sends `LOAD` with every active booking, then the claims and the waitlist, so nothing is lost.
