import { AppError } from '../lib/errors.js';
import { toSlot } from '../lib/slots.js';
import { applyPromotions } from '../lib/promotions.js';

export async function syncCore({ prisma, sendToCore, coreTimeoutMs = 3000 }) {
  try {
    const now = new Date();

    const [resources, bookings] = await Promise.all([
      prisma.resource.findMany({
        orderBy: { id: 'asc' },
        select: {
          id: true,
          kind: true,
          units: true,
          restricted: true,
        },
      }),

      prisma.booking.findMany({
        where: {
          status: { in: ['BOOKED', 'PENDING'] },
          end: { gt: now },
        },
        orderBy: { id: 'asc' },
        include: {
          items: {
            select: {
              resourceId: true,
              units: true,
            },
          },
        },
      }),
    ]);

    const coreResources = resources.map((resource) => ({
      id: resource.id,
      kind: resource.kind,
      units: resource.units,
      restricted: resource.restricted,
    }));

    const coreBookings = bookings.map((booking) => ({
      bookingId: booking.id,
      groupId: String(booking.userId),
      slotStart: toSlot(booking.start),
      slotEnd: toSlot(booking.end),
      items: booking.items.map((item) => ({
        resourceId: item.resourceId,
        units: item.units,
      })),
      waitlist: false,
    }));

    const reply = await sendToCore(
      'LOAD',
      {
        resources: coreResources,
        bookings: coreBookings,
      },
      { timeoutMs: coreTimeoutMs },
    );

    if (
      !reply ||
      reply.ok !== true ||
      !reply.loaded ||
      reply.loaded.resources !== coreResources.length ||
      reply.loaded.bookings !== coreBookings.length
    ) {
      throw new Error(
        reply?.error?.message || 'Core did not confirm the loaded database state',
      );
    }

    const replayed = await replayClaimsAndWaitlist({ prisma, sendToCore, coreTimeoutMs, now });

    console.log(
      `Core synchronized: ${coreResources.length} resources, ${coreBookings.length} active bookings, `
        + `${replayed.claims} claims, ${replayed.waitlisted} waitlisted.`,
    );

    return reply.loaded;
  } catch (error) {
    if (error instanceof AppError && error.status === 503) {
      throw error;
    }

    throw new AppError(
      'CORE_UNAVAILABLE',
      503,
      `Could not synchronize database state with Core: ${error.message}`,
    );
  }
}

// Task 3.4: LOAD clears the core's claims and waitlists, so send them again:
// first the saved claims (they change the Banker's check), then the waitlisted
// bookings in the order they joined, so first come, first served still holds.
// A waitlisted booking that now fits is booked straight away.
export async function replayClaimsAndWaitlist({ prisma, sendToCore, coreTimeoutMs = 3000, now = new Date() }) {
  const claims = prisma.claim
    ? await prisma.claim.findMany({ where: { end: { gt: now } }, orderBy: { id: 'asc' } })
    : [];
  for (const claim of claims) {
    const reply = await sendToCore(
      'CLAIM',
      {
        groupId: String(claim.userId),
        slotStart: toSlot(claim.start),
        slotEnd: toSlot(claim.end),
        max: claim.max,
      },
      { timeoutMs: coreTimeoutMs },
    );
    if (reply?.ok !== true || reply.status !== 'CLAIMED') {
      console.warn(`Claim ${claim.id} was not restored: ${reply?.reason || reply?.error?.message || 'no reply'}`);
    }
  }

  const waiting = await prisma.booking.findMany({
    where: { status: 'WAITLISTED', end: { gt: now } },
    orderBy: { id: 'asc' },
    include: { items: { select: { resourceId: true, units: true } } },
  });
  const nowBooked = [];
  for (const booking of waiting) {
    const reply = await sendToCore(
      'BOOK',
      {
        bookingId: booking.id,
        groupId: String(booking.userId),
        slotStart: toSlot(booking.start),
        slotEnd: toSlot(booking.end),
        items: booking.items.map((item) => ({ resourceId: item.resourceId, units: item.units })),
        waitlist: true,
      },
      { timeoutMs: coreTimeoutMs },
    );
    if (reply?.ok === true && reply.status === 'BOOKED') nowBooked.push(booking.id);
    else if (reply?.ok !== true || reply.status !== 'WAITLISTED') {
      console.warn(`Waitlisted booking ${booking.id} was not restored: ${reply?.reason || reply?.error?.message || 'no reply'}`);
    }
  }
  await applyPromotions(prisma, nowBooked);
  return { claims: claims.length, waitlisted: waiting.length };
}

// Task 2.4: keep trying until bookingd answers. On Render (and in dev.sh) the API
// and bookingd start together, so the core may not be listening yet; crashing
// would only make the platform restart everything. Retries every `retryMs`
// (2 s by default). `sleep` and `log` can be replaced in tests.
export async function syncCoreWithRetry({
  prisma,
  sendToCore,
  coreTimeoutMs = 3000,
  retryMs = 2000,
  maxAttempts = Infinity,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = console,
}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await syncCore({ prisma, sendToCore, coreTimeoutMs });
    } catch (error) {
      if (attempt >= maxAttempts) throw error;
      log.warn(
        `Core not ready (attempt ${attempt}): ${error.message}. Retrying in ${retryMs / 1000} s...`,
      );
      await sleep(retryMs);
    }
  }
}
