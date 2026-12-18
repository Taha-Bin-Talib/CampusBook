
const net = require("net");

const args = process.argv.slice(2);

function getArg(name, fallback) {
    const index = args.indexOf(name);
    return index === -1 ? fallback : args[index + 1];
}

const target = getArg("--target", "socket");
const socketPath = getArg("--socket", "/tmp/campusbook.sock");

if (target !== "socket") {
    console.error("HTTP mode will be added in Sprint 4.");
    process.exit(1);
}

const SLOT_START = 60000;
const TOTAL_BOOKINGS = 500;
const TOTAL_SLOTS = 20;

function sendRequest(request) {
    return new Promise((resolve, reject) => {
        const start = process.hrtime.bigint();
        const client = net.createConnection(socketPath);
        let response = "";

        client.setTimeout(10000);

        client.on("connect", () => {
            client.write(JSON.stringify(request) + "\n");
        });

        client.on("data", (data) => {
            response += data.toString();

            if (response.includes("\n")) {
                const end = process.hrtime.bigint();
                client.end();

                try {
                    const result = JSON.parse(response.trim().split("\n")[0]);
                    const latency = Number(end - start) / 1e6;
                    resolve({ result, latency });
                } catch (error) {
                    reject(error);
                }
            }
        });

        client.on("timeout", () => {
            client.destroy();
            reject(new Error("Request timed out"));
        });

        client.on("error", reject);
    });
}

function percentile(values, percent) {
    const sorted = [...values].sort((a, b) => a - b);
    const index = Math.ceil(percent / 100 * sorted.length) - 1;
    return sorted[Math.max(0, index)];
}

// Requests for the same slot are sent back to back (25 in a row for slot 1,
// then 25 for slot 2, ...). They then reach bookingd at nearly the same moment,
// which is what exposes the race with --no-locks. Spreading them round-robin
// (i % totalSlots) put 20 other requests between any two for the same slot,
// so they never overlapped and --no-locks showed 0 double bookings.
function slotForRequest(i) {
    return SLOT_START + Math.floor(i / (TOTAL_BOOKINGS / TOTAL_SLOTS));
}

async function main() {
    const slotStart = SLOT_START;
    const totalBookings = TOTAL_BOOKINGS;
    const totalSlots = TOTAL_SLOTS;

    console.log("Starting CampusBook load test...");

    await sendRequest({
        id: "load-1",
        op: "LOAD",
        resources: [
            {
                id: 1,
                kind: "LAB",
                units: 1,
                restricted: false
            }
        ],
        bookings: []
    });

    const requests = [];

    for (let i = 0; i < totalBookings; i++) {
        const slot = slotForRequest(i);

        requests.push(
            sendRequest({
                id: `book-${i + 1}`,
                op: "BOOK",
                bookingId: i + 1,
                groupId: `user-${i + 1}`,
                slotStart: slot,
                slotEnd: slot + 1,
                items: [
                    {
                        resourceId: 1,
                        units: 1
                    }
                ],
                waitlist: false
            })
        );
    }

    const results = await Promise.all(requests);

    let booked = 0;
    let refused = 0;
    const slotBookings = {};
    const latencies = [];

    for (let i = 0; i < results.length; i++) {
        const result = results[i].result;
        latencies.push(results[i].latency);

        if (result.status === "BOOKED") {
            booked++;

            const slot = slotForRequest(i);
            slotBookings[slot] = (slotBookings[slot] || 0) + 1;
        } else if (result.status === "REFUSED") {
            refused++;
        }
    }

    const doubleBookings = Object.values(slotBookings)
        .filter(count => count > 1).length;

    console.log("\nCampusBook Load Test Results");
    console.log("--------------------------------");
    console.log("Total requests:", totalBookings + 1);
    console.log("BOOK requests:", totalBookings);
    console.log("BOOKED:", booked);
    console.log("REFUSED:", refused);
    console.log("Double-booked slots:", doubleBookings);
    console.log("Latency p50:", percentile(latencies, 50).toFixed(2), "ms");
    console.log("Latency p95:", percentile(latencies, 95).toFixed(2), "ms");
    console.log("--------------------------------");
}

main().catch(error => {
    console.error("Load test failed:", error.message);
    process.exit(1);
});
