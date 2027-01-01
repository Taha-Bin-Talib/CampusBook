import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AppError } from '../src/lib/errors.js';

const USER = { id: 7, name: 'Test User', email: 'test@umt.edu.pk' };

const LAB = {
  id: 1,
  name: 'SST Lab 1',
  restricted: false,
};

const RESTRICTED_LAB = {
  id: 2,
  name: 'Robotics Lab',
  restricted: true,
};

const START = '2027-01-05T03:00:00.000Z';
const END = '2027-01-05T04:00:00.000Z';

const BODY = {
  items: [{ resourceId: 1, units: 1 }],
  start: START,
  end: END,
};

function authenticatedUser(_req, _res, next) {
  _req.user = USER;
  next();
}

function makeBooking(status = 'PROCESSING') {
  return {
    id: 101,
    userId: USER.id,
    start: new Date(START),
    end: new Date(END),
    status,
    rejectReason: null,
    items: [
      {
        resourceId: 1,
        units: 1,
        resource: LAB,
      },
    ],
    user: USER,
  };
}

let prisma;
let core;
let createdBooking;

beforeEach(() => {
  createdBooking = makeBooking();

  prisma = {
    resource: {
      findMany: jest.fn(async ({ where }) => {
        if (where.id.in.includes(2)) return [RESTRICTED_LAB];
        return [LAB];
      }),
    },
    booking: {
      findMany: jest.fn(async () => [createdBooking]),
      findUnique: jest.fn(async () => createdBooking),
      create: jest.fn(async () => createdBooking),
      update: jest.fn(async ({ data }) => ({
        ...createdBooking,
        status: data.status,
      })),
      delete: jest.fn(async () => createdBooking),
    },
  };

  core = jest.fn(async () => ({
    ok: true,
    status: 'BOOKED',
    bookingId: 101,
  }));
});

function makeApp() {
  return createApp({
    now: () => Date.parse('2027-01-01T00:00:00Z'), // fixed clock: the dates below are in the future
    prisma,
    sendToCore: core,
    requireAuth: authenticatedUser,
  });
}

describe('DELETE /api/bookings/:id', () => {
  beforeEach(() => {
    createdBooking = makeBooking('BOOKED');
  });

  test('owner can cancel a booking', async () => {
    core.mockResolvedValueOnce({
      ok: true,
      status: 'CANCELLED',
      bookingId: 101,
      promoted: [],
    });

    prisma.booking.update.mockImplementationOnce(async ({ data }) => ({
      ...createdBooking,
      status: data.status,
    }));

    const res = await request(makeApp()).delete('/api/bookings/101');

    expect(res.status).toBe(200);
    expect(res.body.booking.status).toBe('CANCELLED');
    expect(res.body.promoted).toEqual([]);
    expect(core).toHaveBeenCalledWith(
      'CANCEL',
      { bookingId: 101 },
      expect.any(Object),
    );
  });

  test('processing booking cannot be cancelled', async () => {
    createdBooking = makeBooking('PROCESSING');

    const res = await request(makeApp()).delete('/api/bookings/101');

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(core).not.toHaveBeenCalled();
    expect(prisma.booking.update).not.toHaveBeenCalled();
  });

  test('another user cannot cancel the booking', async () => {
    const otherUserApp = createApp({
    now: () => Date.parse('2027-01-01T00:00:00Z'), // fixed clock: the dates below are in the future
      prisma,
      sendToCore: core,
      requireAuth: (req, _res, next) => {
        req.user = { id: 99, role: 'USER' };
        next();
      },
    });

    const res = await request(otherUserApp).delete('/api/bookings/101');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(core).not.toHaveBeenCalled();
    expect(prisma.booking.update).not.toHaveBeenCalled();
  });

  test('nonexistent booking returns 404', async () => {
    prisma.booking.findUnique.mockResolvedValueOnce(null);

    const res = await request(makeApp()).delete('/api/bookings/999');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(core).not.toHaveBeenCalled();
  });

  test('Core unavailable returns 503', async () => {
    core.mockRejectedValueOnce(
      new AppError('CORE_UNAVAILABLE', 503, 'Core is not answering'),
    );

    const res = await request(makeApp()).delete('/api/bookings/101');

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('CORE_UNAVAILABLE');
    expect(prisma.booking.update).not.toHaveBeenCalled();
  });

  test('invalid booking ID returns 400', async () => {
    const res = await request(makeApp()).delete('/api/bookings/abc');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(core).not.toHaveBeenCalled();
  });
});

describe('GET /api/bookings/mine', () => {
  test('returns only the authenticated user bookings, newest first', async () => {
    const res = await request(makeApp()).get('/api/bookings/mine');

    expect(res.status).toBe(200);
    expect(res.body.bookings).toHaveLength(1);
    expect(res.body.bookings[0]).toMatchObject({
      id: 101,
      status: 'PROCESSING',
      items: [
        {
          resourceId: 1,
          resourceName: 'SST Lab 1',
          units: 1,
        },
      ],
      user: USER,
    });

    expect(prisma.booking.findMany).toHaveBeenCalledWith({
      where: { userId: USER.id },
      orderBy: { createdAt: 'desc' },
      include: {
        items: { include: { resource: true } },
        user: { select: { id: true, name: true, email: true } },
      },
    });
  });

  test('returns an empty list when the user has no bookings', async () => {
    prisma.booking.findMany.mockResolvedValueOnce([]);

    const res = await request(makeApp()).get('/api/bookings/mine');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ bookings: [] });
  });
});

describe('POST /api/bookings', () => {
  test('creates a booking and returns BOOKED', async () => {
    const res = await request(makeApp())
      .post('/api/bookings')
      .send(BODY);

    expect(res.status).toBe(201);
    expect(res.body.booking.status).toBe('BOOKED');
    expect(res.body.booking.id).toBe(101);
    expect(res.body.booking.items[0]).toEqual({
      resourceId: 1,
      resourceName: 'SST Lab 1',
      units: 1,
    });

    expect(prisma.booking.create).toHaveBeenCalledTimes(1);
    expect(prisma.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 101 },
        data: { status: 'BOOKED' },
      }),
    );

    expect(core).toHaveBeenCalledWith(
      'BOOK',
      expect.objectContaining({
        bookingId: 101,
        groupId: '7',
        waitlist: false,
      }),
      expect.any(Object),
    );
  });

  test('restricted resource booking becomes PENDING', async () => {
    const res = await request(makeApp())
      .post('/api/bookings')
      .send({
        ...BODY,
        items: [{ resourceId: 2, units: 1 }],
      });

    expect(res.status).toBe(201);
    expect(res.body.booking.status).toBe('PENDING');
  });

  test('Core refusal returns 409 and removes the temporary booking', async () => {
    core.mockResolvedValueOnce({
      ok: true,
      status: 'REFUSED',
      reason: 'SLOT_TAKEN',
      bookingId: 101,
    });

    const res = await request(makeApp())
      .post('/api/bookings')
      .send(BODY);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(res.body.error.message).toBe('SLOT_TAKEN');
    expect(prisma.booking.delete).toHaveBeenCalledWith({
      where: { id: 101 },
    });
  });

  test('Core unavailable returns 503 and removes the temporary booking', async () => {
    core.mockRejectedValueOnce(
      new AppError('CORE_UNAVAILABLE', 503, 'Core is not answering'),
    );

    const res = await request(makeApp())
      .post('/api/bookings')
      .send(BODY);

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('CORE_UNAVAILABLE');
    expect(prisma.booking.delete).toHaveBeenCalledWith({
      where: { id: 101 },
    });
  });

  test('cancels the Core booking if the database update fails', async () => {
    core
      .mockImplementationOnce(async () => ({
        ok: true,
        status: 'BOOKED',
        bookingId: 101,
      }))
      .mockImplementationOnce(async () => ({
        ok: true,
        status: 'CANCELLED',
        bookingId: 101,
        promoted: [],
      }));

    prisma.booking.update.mockRejectedValueOnce(
      new Error('Database update failed'),
    );

    const res = await request(makeApp())
      .post('/api/bookings')
      .send(BODY);

    expect(res.status).toBe(500);
    expect(core).toHaveBeenCalledTimes(2);
    expect(core.mock.calls[1][0]).toBe('CANCEL');
    expect(core.mock.calls[1][1]).toEqual({ bookingId: 101 });
    expect(prisma.booking.delete).toHaveBeenCalledWith({
      where: { id: 101 },
    });
  });

  test('retains the booking for reconciliation if Core rollback fails', async () => {
    core
      .mockImplementationOnce(async () => ({
        ok: true,
        status: 'BOOKED',
        bookingId: 101,
      }))
      .mockRejectedValueOnce(
        new AppError('CORE_UNAVAILABLE', 503, 'Rollback failed'),
      );

    prisma.booking.update.mockRejectedValueOnce(
      new Error('Database update failed'),
    );

    const res = await request(makeApp())
      .post('/api/bookings')
      .send(BODY);

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('CORE_UNAVAILABLE');
    expect(core).toHaveBeenCalledTimes(2);
    expect(core.mock.calls[1][0]).toBe('CANCEL');
    expect(prisma.booking.delete).not.toHaveBeenCalled();
  });

  test('invalid booking data returns 400', async () => {
    const res = await request(makeApp())
      .post('/api/bookings')
      .send({
        ...BODY,
        items: [],
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(core).not.toHaveBeenCalled();
    expect(prisma.booking.create).not.toHaveBeenCalled();
  });
});
