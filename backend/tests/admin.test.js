import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';

const ADMIN = { id: 1, name: 'Admin', email: 'admin@test.com', role: 'ADMIN' };
const USER = { id: 7, name: 'Test User', email: 'user@test.com', role: 'USER' };

const booking = {
  id: 101,
  userId: 7,
  start: new Date('2027-01-05T03:00:00.000Z'),
  end: new Date('2027-01-05T04:00:00.000Z'),
  status: 'PENDING',
  rejectReason: null,
  createdAt: new Date('2026-12-28T10:00:00.000Z'),
  user: USER,
  items: [{
    resourceId: 1,
    units: 2,
    resource: { id: 1, name: 'Robotics Lab' },
  }],
};

let prisma;
let core;

function makeApp(user = ADMIN) {
  return createApp({
    prisma,
    sendToCore: core,
    requireAuth: (req, _res, next) => {
      req.user = user;
      next();
    },
  });
}

beforeEach(() => {
  prisma = {
    booking: {
      findMany: jest.fn(async () => [booking]),
      findUnique: jest.fn(async () => booking),
      update: jest.fn(async ({ data }) => ({
        ...booking,
        ...data,
      })),
    },
  };

  core = jest.fn(async () => ({
    ok: true,
    status: 'CANCELLED',
    bookingId: 101,
    promoted: [],
  }));
});

describe('Admin booking routes', () => {
  test('lists pending bookings', async () => {
    const res = await request(makeApp()).get('/api/admin/bookings/pending');

    expect(res.status).toBe(200);
    expect(res.body.bookings).toHaveLength(1);
    expect(res.body.bookings[0].status).toBe('PENDING');
    expect(res.body.bookings[0].items[0].resourceName).toBe('Robotics Lab');
  });

  test('approves a pending booking', async () => {
    const res = await request(makeApp()).post('/api/admin/bookings/101/approve');

    expect(res.status).toBe(200);
    expect(res.body.booking.status).toBe('BOOKED');
    expect(prisma.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 101 },
        data: { status: 'BOOKED' },
      }),
    );
    expect(core).not.toHaveBeenCalled();
  });

  test('rejects a pending booking and releases its Core reservation', async () => {
    const res = await request(makeApp())
      .post('/api/admin/bookings/101/reject')
      .send({ reason: 'Insufficient academic justification' });

    expect(res.status).toBe(200);
    expect(res.body.booking.status).toBe('REJECTED');
    expect(res.body.booking.rejectReason).toBe(
      'Insufficient academic justification',
    );
    expect(res.body.promoted).toEqual([]);

    expect(core).toHaveBeenCalledWith(
      'CANCEL',
      { bookingId: 101 },
      expect.any(Object),
    );

    expect(prisma.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 101 },
        data: {
          status: 'REJECTED',
          rejectReason: 'Insufficient academic justification',
        },
      }),
    );
  });

  test('rejects an empty rejection reason', async () => {
    const res = await request(makeApp())
      .post('/api/admin/bookings/101/reject')
      .send({ reason: '   ' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(core).not.toHaveBeenCalled();
    expect(prisma.booking.update).not.toHaveBeenCalled();
  });

  test('does not reject if Core cannot cancel the booking', async () => {
    core.mockResolvedValueOnce({
      ok: false,
      error: { code: 'CORE_ERROR', message: 'Cancellation failed' },
    });

    const res = await request(makeApp())
      .post('/api/admin/bookings/101/reject')
      .send({ reason: 'No longer required' });

    expect(res.status).toBe(503);
    expect(prisma.booking.update).not.toHaveBeenCalled();
  });

  test('lists booking history with a status filter', async () => {
    const res = await request(makeApp()).get('/api/admin/history?status=REJECTED');

    expect(res.status).toBe(200);
    expect(prisma.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'REJECTED' },
      }),
    );
  });

  test('exports booking history as Excel-compatible CSV', async () => {
    const res = await request(makeApp()).get('/api/admin/history/export');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.text).toContain('Booking ID');
    expect(res.text).toContain('User Email');
    expect(res.text).toContain('Rejection Reason');
    expect(res.text).toContain('Robotics Lab');
  });

  test('denies admin endpoints to ordinary users', async () => {
    const res = await request(makeApp(USER)).get('/api/admin/bookings/pending');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(prisma.booking.findMany).not.toHaveBeenCalled();
  });

  test('returns 404 when booking does not exist', async () => {
    prisma.booking.findUnique.mockResolvedValueOnce(null);

    const res = await request(makeApp()).post('/api/admin/bookings/999/approve');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
