# CampusBook Load Test

## Overview

The `loadtest.js` script measures the performance of the CampusBook core booking server.

It sends one `LOAD` request to prepare a test lab, followed by 500 concurrent `BOOK` requests distributed across 20 time slots.

The script measures:
- Total requests
- Successful bookings (`BOOKED`)
- Refused bookings (`REFUSED`)
- Double-booked slots
- 50th percentile latency (p50)
- 95th percentile latency (p95)

## Requirements

- Node.js
- CampusBook socket server (`bookingd`) running
- No additional Node.js packages are required

## Running the test

Start the CampusBook server first. Then, from the project root, run:

```bash
node scripts/loadtest.js --target socket --socket /tmp/campusbook.sock
```

The default socket path is `/tmp/campusbook.sock`.

## Understanding the results

| Measurement | Meaning |
|---|---|
| Total requests | LOAD request plus BOOK requests |
| BOOKED | Number of successful bookings |
| REFUSED | Number of refused bookings |
| Double-booked slots | Slots that received more than one successful booking |
| p50 | Median request latency in milliseconds |
| p95 | 95th percentile request latency in milliseconds |

## Acceptance criteria

With locking enabled:
- 20 bookings should succeed.
- Double-booked slots should be 0.
- Repeat the test five times.

With locking disabled:
- Double bookings should occur in most runs.

Record actual test results here after the server and protocol are ready.

## HTTP mode

HTTP mode will be added in Sprint 4:

```bash
node scripts/loadtest.js --target http --url <api-url> --token <jwt>
```
