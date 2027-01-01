// Owner: M1 work, done by Talha Irfan (task 3.4). Tests for the backend side of
// the waitlist: cancelling promotes waiting bookings, a waitlisted booking can be
// cancelled, and the startup sync sends claims and the waitlist to the core again.
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { applyPromotions } from '../src/lib/promotions.js';
import { replayClaimsAndWaitlist } from '../src/core/sync.js';

const ALICE = { id: 7, name: 'Alice', email: 'alice@umt.edu.pk', role: 'USER' };
const ADMIN = { id: 1, name: 'Admin', email: 'admin@umt.edu.pk', role: 'ADMIN' };
const START = new Date('2027-01-05T03:00:00.000Z');
const END = new Date('2027-01-05T04:00:00.000Z');
const LAB = { id: 1, name: 'SST Lab 1', restricted: false };
const ROBOTICS = { id: 2, name: 'Robotics Lab', restricted: true };

function booking(id, status, resource = LAB, userId = ALICE.id) {
  return {
    id,
    userId,
    start: START,
    end: END,
    status,
    rejectReason: null,
    items: [{ resourceId: resource.id, units: 1, resource }],
    user: { id: userId, name: 'User', email: 'u@umt.edu.pk' },
  };
}

// A tiny in-memory booking table, so a test can check what each row ends up as.
function fakePrisma(rows) {
  const table = new Map(rows.map((b) => [b.id, { ...b }]));
  const matches = (b, where = {}) => {
    if (where.id?.in && !where.id.in.includes(b.id)) return false;
    if (typeof where.id === 'number' && where.id !== b.id) return false;
    if (typeof where.status === 'string' && where.status !== b.status) return false;
    if (where.status?.in && !where.status.in.includes(b.status)) return false;
    return true;
  };
  return {
    table,
    resource: { findMany: jest.fn(async () => [LAB]) },
    booking: {
      findMany: jest.fn(async ({ where }) => [...table.values()].filter((b) => matches(b, where))),
      findUnique: jest.fn(async ({ where }) => table.get(where.id) || null),
      update: jest.fn(async ({ where, data }) => {
        const row = table.get(where.id);
        if (!row || !matches(row, where)) {
          const error = new Error('Record to update not found.');
          error.code = 'P2025';
          throw error;
        }
        Object.assign(row, data);
        return { ...row };
      }),
      create: jest.fn(),
      delete: jest.fn(async ({ where }) => table.delete(where.id)),
    },
  };
}

let core;
beforeEach(() => {
  core = jest.fn();
});

function app(prisma, user = ALICE) {
  return createApp({
    now: () => Date.parse('2027-01-01T00:00:00Z'), // fixed clock: the dates below are in the future
    prisma,
    sendToCore: core,
    requireAuth: (req, _res, next) => {
      req.user = user;
      next();
    },
  });
}

describe('DELETE /api/bookings/:id with the waitlist', () => {
  test('A cancels: the waiting bookings the core promoted become BOOKED, or PENDING for a restricted lab', async () => {
    const prisma = fakePrisma([
      booking(101, 'BOOKED'),
      booking(202, 'WAITLISTED', LAB, 8),
      booking(203, 'WAITLISTED', ROBOTICS, 9),
    ]);
    core.mockResolvedValueOnce({ ok: true, status: 'CANCELLED', bookingId: 101, promoted: [202, 203] });

    const res = await request(app(prisma)).delete('/api/bookings/101');

    expect(res.status).toBe(200);
    expect(res.body.booking.status).toBe('CANCELLED');
    expect(res.body.promoted).toEqual([202, 203]);
    expect(prisma.table.get(202).status).toBe('BOOKED');
    expect(prisma.table.get(203).status).toBe('PENDING'); // still needs a lab attendant
  });

  test('a waitlisted booking can be cancelled (it leaves the queue)', async () => {
    const prisma = fakePrisma([booking(202, 'WAITLISTED')]);
    core.mockResolvedValueOnce({ ok: true, status: 'CANCELLED', bookingId: 202, promoted: [] });

    const res = await request(app(prisma)).delete('/api/bookings/202');

    expect(res.status).toBe(200);
    expect(res.body.booking.status).toBe('CANCELLED');
    expect(core).toHaveBeenCalledWith('CANCEL', { bookingId: 202 }, expect.any(Object));
  });

  test('a promotion never reopens a booking that was closed in the meantime', async () => {
    const prisma = fakePrisma([booking(101, 'BOOKED'), booking(202, 'CANCELLED', LAB, 8)]);
    core.mockResolvedValueOnce({ ok: true, status: 'CANCELLED', bookingId: 101, promoted: [202] });

    const res = await request(app(prisma)).delete('/api/bookings/101');

    expect(res.status).toBe(200);
    expect(prisma.table.get(202).status).toBe('CANCELLED');
  });
});

describe('POST /api/bookings with waitlist:true', () => {
  const body = {
    items: [{ resourceId: 1, units: 1 }],
    start: START.toISOString(),
    end: END.toISOString(),
    waitlist: true,
  };

  test('a full slot gives 201 WAITLISTED', async () => {
    const prisma = fakePrisma([]);
    prisma.booking.create.mockImplementation(async () => {
      prisma.table.set(301, booking(301, 'PROCESSING'));
      return booking(301, 'PROCESSING');
    });
    core.mockResolvedValueOnce({ ok: true, status: 'WAITLISTED', bookingId: 301 });

    const res = await request(app(prisma)).post('/api/bookings').send(body);

    expect(res.status).toBe(201);
    expect(res.body.booking.status).toBe('WAITLISTED');
    expect(core.mock.calls[0][1].waitlist).toBe(true);
  });

  test('if it is promoted before the POST finishes, it stays BOOKED', async () => {
    const prisma = fakePrisma([]);
    prisma.booking.create.mockImplementation(async () => {
      prisma.table.set(301, booking(301, 'PROCESSING'));
      return booking(301, 'PROCESSING');
    });
    core.mockImplementationOnce(async () => {
      // Someone cancels between the core's reply and the database write.
      await applyPromotions(prisma, [301]);
      return { ok: true, status: 'WAITLISTED', bookingId: 301 };
    });

    const res = await request(app(prisma)).post('/api/bookings').send(body);

    expect(res.status).toBe(201);
    expect(res.body.booking.status).toBe('BOOKED');
    expect(prisma.table.get(301).status).toBe('BOOKED');
  });
});

describe('Admin reject with the waitlist', () => {
  test('rejecting frees the slot and the next waiting booking is booked', async () => {
    const prisma = fakePrisma([booking(101, 'PENDING', ROBOTICS), booking(202, 'WAITLISTED', LAB, 8)]);
    core.mockResolvedValueOnce({ ok: true, status: 'CANCELLED', bookingId: 101, promoted: [202] });

    const res = await request(app(prisma, ADMIN))
      .post('/api/admin/bookings/101/reject')
      .send({ reason: 'Lab closed for maintenance' });

    expect(res.status).toBe(200);
    expect(res.body.booking.status).toBe('REJECTED');
    expect(res.body.promoted).toEqual([202]);
    expect(prisma.table.get(202).status).toBe('BOOKED');
  });
});

describe('Startup replay of claims and the waitlist', () => {
  test('claims are sent first, then waitlisted bookings in order; one that now fits is booked', async () => {
    const prisma = fakePrisma([booking(402, 'WAITLISTED', LAB, 8), booking(401, 'WAITLISTED', LAB, 9)]);
    prisma.claim = {
      findMany: jest.fn(async () => [{ id: 1, userId: 7, start: START, end: END, max: [{ resourceId: 6, units: 2 }] }]),
    };
    // findMany in the fake ignores orderBy, so sort as the database would.
    const original = prisma.booking.findMany;
    prisma.booking.findMany = jest.fn(async (args) => (await original(args)).sort((a, b) => a.id - b.id));
    core
      .mockResolvedValueOnce({ ok: true, status: 'CLAIMED' })
      .mockResolvedValueOnce({ ok: true, status: 'BOOKED', bookingId: 401 })
      .mockResolvedValueOnce({ ok: true, status: 'WAITLISTED', bookingId: 402 });

    const result = await replayClaimsAndWaitlist({ prisma, sendToCore: core, now: new Date('2027-01-01') });

    expect(result).toEqual({ claims: 1, waitlisted: 2 });
    expect(core.mock.calls.map((c) => c[0])).toEqual(['CLAIM', 'BOOK', 'BOOK']);
    expect(core.mock.calls[0][1]).toEqual(
      expect.objectContaining({ groupId: '7', max: [{ resourceId: 6, units: 2 }] }),
    );
    expect(core.mock.calls[1][1]).toEqual(expect.objectContaining({ bookingId: 401, waitlist: true }));
    expect(core.mock.calls[2][1]).toEqual(expect.objectContaining({ bookingId: 402, waitlist: true }));
    expect(prisma.claim.findMany.mock.calls[0][0].where.end.gt).toEqual(new Date('2027-01-01'));
    expect(prisma.table.get(401).status).toBe('BOOKED');
    expect(prisma.table.get(402).status).toBe('WAITLISTED');
  });
});
