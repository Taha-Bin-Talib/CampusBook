// Owner: M1 (Taha Bin Talib). Requests still waiting when their time comes are
// closed automatically; admins can reject a booking the core no longer holds;
// a booking that has started can no longer be approved.
import { describe, expect, jest, test } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { EXPIRY_REASONS, expireStaleBookings, makeExpirer } from '../src/lib/expire.js';

const NOW = Date.parse('2027-01-01T15:00:00.000Z'); // Fri 1 Jan 2027, 20:00 Pakistan time
const PAST = new Date('2026-12-30T03:00:00.000Z'); // Wed 30 Dec, 08:00 PKT
const FUTURE = new Date('2027-01-04T05:00:00.000Z'); // Mon 4 Jan, 10:00 PKT
const ROBOTICS = { id: 4, name: 'Robotics Lab', restricted: true };

function booking(id, status, start, extra = {}) {
  return {
    id,
    userId: 7,
    status,
    start,
    end: new Date(start.getTime() + 3600_000),
    rejectReason: null,
    createdAt: new Date(start.getTime() - 86_400_000),
    items: [{ resourceId: 4, units: 1, resource: ROBOTICS }],
    user: { id: 7, name: 'Demo User', email: 'demo@umt.edu.pk' },
    ...extra,
  };
}

// Small in-memory booking table that understands the queries used here.
function fakePrisma(rows) {
  const table = new Map(rows.map((b) => [b.id, { ...b }]));
  const match = (b, w = {}) => {
    if (typeof w.id === 'number' && b.id !== w.id) return false;
    if (w.id?.in && !w.id.in.includes(b.id)) return false;
    if (typeof w.status === 'string' && b.status !== w.status) return false;
    if (w.status?.in && !w.status.in.includes(b.status)) return false;
    if (w.start?.lte && !(b.start <= w.start.lte)) return false;
    return true;
  };
  return {
    table,
    booking: {
      findMany: jest.fn(async ({ where }) => [...table.values()].filter((b) => match(b, where))),
      findUnique: jest.fn(async ({ where }) => table.get(where.id) || null),
      update: jest.fn(async ({ where, data }) => Object.assign(table.get(where.id), data)),
      updateMany: jest.fn(async ({ where, data }) => {
        const rowsHit = [...table.values()].filter((b) => match(b, where));
        rowsHit.forEach((b) => Object.assign(b, data));
        return { count: rowsHit.length };
      }),
    },
  };
}

describe('expireStaleBookings', () => {
  test('a pending request whose time passed is rejected with a reason, and the core frees it', async () => {
    const prisma = fakePrisma([booking(21, 'PENDING', PAST), booking(22, 'PENDING', FUTURE)]);
    const core = jest.fn(async () => ({ ok: true, status: 'CANCELLED', promoted: [] }));

    const closed = await expireStaleBookings({ prisma, sendToCore: core, now: NOW });

    expect(closed).toBe(1);
    expect(core).toHaveBeenCalledWith('CANCEL', { bookingId: 21 }, expect.any(Object));
    expect(prisma.table.get(21)).toMatchObject({ status: 'REJECTED', rejectReason: EXPIRY_REASONS.PENDING });
    expect(prisma.table.get(22).status).toBe('PENDING'); // still in the future
  });

  test('a waitlisted request whose time passed is rejected with the waitlist reason', async () => {
    const prisma = fakePrisma([booking(30, 'WAITLISTED', PAST)]);
    const core = jest.fn(async () => ({ ok: true, status: 'CANCELLED', promoted: [] }));

    await expireStaleBookings({ prisma, sendToCore: core, now: NOW });

    expect(prisma.table.get(30)).toMatchObject({ status: 'REJECTED', rejectReason: EXPIRY_REASONS.WAITLISTED });
  });

  test('a booking the core no longer knows is still closed', async () => {
    const prisma = fakePrisma([booking(21, 'PENDING', PAST)]);
    const core = jest.fn(async () => ({ ok: false, error: { code: 'UNKNOWN_BOOKING', message: 'no booking with id 21' } }));

    expect(await expireStaleBookings({ prisma, sendToCore: core, now: NOW })).toBe(1);
    expect(prisma.table.get(21).status).toBe('REJECTED');
  });

  test('if the core is down nothing changes, so the next round can retry', async () => {
    const prisma = fakePrisma([booking(21, 'PENDING', PAST)]);
    const core = jest.fn(async () => {
      throw new Error('connect ENOENT');
    });

    expect(await expireStaleBookings({ prisma, sendToCore: core, now: NOW })).toBe(0);
    expect(prisma.table.get(21).status).toBe('PENDING');
  });

  test('freeing a started booking can promote a waiter for the rest of that time', async () => {
    const prisma = fakePrisma([booking(21, 'PENDING', PAST), booking(40, 'WAITLISTED', FUTURE)]);
    prisma.booking.findMany.mockImplementation(async ({ where }) =>
      // The promotion lookup asks for WAITLISTED rows by id.
      [...prisma.table.values()].filter((b) =>
        where.id?.in ? where.id.in.includes(b.id) && where.status.in.includes(b.status) : where.status.in.includes(b.status) && b.start <= where.start.lte,
      ),
    );
    const core = jest.fn(async () => ({ ok: true, status: 'CANCELLED', promoted: [40] }));

    await expireStaleBookings({ prisma, sendToCore: core, now: NOW });

    expect(prisma.table.get(40).status).toBe('PENDING'); // promoted; restricted lab, so it still needs approval
  });

  test('makeExpirer runs at most once per gap unless forced', async () => {
    const prisma = fakePrisma([]);
    let t = NOW;
    const run = makeExpirer({ prisma, sendToCore: jest.fn(), now: () => t }, { minGapMs: 10_000 });

    await run();
    await run();
    t += 11_000;
    await run();
    await run(true);

    expect(prisma.booking.findMany).toHaveBeenCalledTimes(3);
  });
});

describe('admin routes with past bookings', () => {
  const adminApp = (prisma, core, extra = {}) =>
    createApp({
      now: () => NOW,
      prisma,
      sendToCore: core,
      requireAuth: (req, _res, next) => {
        req.user = { id: 1, role: 'ADMIN' };
        next();
      },
      ...extra,
    });

  test('reject works even when the core no longer holds the booking', async () => {
    const prisma = fakePrisma([booking(21, 'PENDING', PAST)]);
    const core = jest.fn(async () => ({ ok: false, error: { code: 'UNKNOWN_BOOKING', message: 'no booking with id 21' } }));

    const res = await request(adminApp(prisma, core)).post('/api/admin/bookings/21/reject').send({ reason: 'Too late' });

    expect(res.status).toBe(200);
    expect(res.body.booking.status).toBe('REJECTED');
    expect(res.body.promoted).toEqual([]);
  });

  test('a booking that has already started cannot be approved', async () => {
    const prisma = fakePrisma([booking(21, 'PENDING', PAST)]);

    const res = await request(adminApp(prisma, jest.fn())).post('/api/admin/bookings/21/approve');

    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/already started/);
    expect(prisma.table.get(21).status).toBe('PENDING');
  });

  test('a future pending booking can still be approved', async () => {
    const prisma = fakePrisma([booking(22, 'PENDING', FUTURE)]);

    const res = await request(adminApp(prisma, jest.fn())).post('/api/admin/bookings/22/approve');

    expect(res.status).toBe(200);
    expect(res.body.booking.status).toBe('BOOKED');
  });

  test('the pending queue closes stale requests before it is listed', async () => {
    const prisma = fakePrisma([booking(21, 'PENDING', PAST), booking(22, 'PENDING', FUTURE)]);
    const core = jest.fn(async () => ({ ok: true, status: 'CANCELLED', promoted: [] }));
    const expireStale = makeExpirer({ prisma, sendToCore: core, now: () => NOW });
    prisma.booking.findMany.mockImplementation(async ({ where }) =>
      [...prisma.table.values()].filter((b) =>
        typeof where.status === 'string' ? b.status === where.status : where.status.in.includes(b.status) && b.start <= where.start.lte,
      ),
    );

    const res = await request(adminApp(prisma, core, { expireStale })).get('/api/admin/bookings/pending');

    expect(res.status).toBe(200);
    expect(res.body.bookings.map((b) => b.id)).toEqual([22]);
    expect(prisma.table.get(21).status).toBe('REJECTED');
  });
});
