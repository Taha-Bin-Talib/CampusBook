// Owner: M1 (Taha Bin Talib). Requests that are still waiting when their time
// comes are closed automatically:
//   PENDING    (a restricted lab nobody approved in time)  -> REJECTED
//   WAITLISTED (the slot never freed up)                   -> REJECTED
// each with a reason the student sees in My bookings. The core is told to
// CANCEL them, which frees the slot and may promote a waiter for a later part
// of it. A booking the core no longer knows (it was never reloaded because its
// time had passed) has nothing to free, so it is closed anyway.
import { promotedIds } from './promotions.js';

export const EXPIRY_REASONS = {
  PENDING: 'No lab attendant approved it before the booking time.',
  WAITLISTED: 'The slot did not free up before the booking time.',
};

export async function expireStaleBookings({ prisma, sendToCore, coreTimeoutMs = 3000, now = Date.now() }) {
  const stale = await prisma.booking.findMany({
    where: { status: { in: ['PENDING', 'WAITLISTED'] }, start: { lte: new Date(now) } },
    orderBy: { id: 'asc' },
    select: { id: true, status: true },
  });

  let closed = 0;
  for (const booking of stale) {
    let reply;
    try {
      reply = await sendToCore('CANCEL', { bookingId: booking.id }, { timeoutMs: coreTimeoutMs });
    } catch {
      break; // core unavailable: leave everything as it is and try again next round
    }
    const unknownToCore = reply?.ok !== true && reply?.error?.code === 'UNKNOWN_BOOKING';
    if (reply?.ok !== true && !unknownToCore) continue; // unexpected core reply: retry next round

    // Only close it if nobody approved or cancelled it meanwhile.
    const result = await prisma.booking.updateMany({
      where: { id: booking.id, status: booking.status },
      data: { status: 'REJECTED', rejectReason: EXPIRY_REASONS[booking.status] },
    });
    closed += result.count;
    if (reply?.ok === true) await promotedIds(prisma, reply.promoted);
  }
  return closed;
}

// For the routes: run at most once every `minGapMs`, never twice at the same time.
export function makeExpirer(deps, { minGapMs = 10_000 } = {}) {
  let running = null;
  let lastRun = 0;
  const run = async (force = false) => {
    const now = (deps.now || Date.now)();
    if (running) return running;
    if (!force && now - lastRun < minGapMs) return 0;
    lastRun = now;
    running = expireStaleBookings({ ...deps, now })
      .catch((err) => {
        console.warn('Expiring stale bookings failed:', err.message);
        return 0;
      })
      .finally(() => {
        running = null;
      });
    return running;
  };
  return run;
}
