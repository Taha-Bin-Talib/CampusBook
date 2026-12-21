import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { syncCore } from '../src/core/sync.js';
import { AppError } from '../src/lib/errors.js';

const resources = [
  { id: 1, kind: 'LAB', units: 1, restricted: false },
  { id: 2, kind: 'EQUIPMENT', units: 5, restricted: true },
];

const bookings = [
  {
    id: 101,
    userId: 7,
    start: new Date('2027-01-05T03:00:00.000Z'),
    end: new Date('2027-01-05T04:00:00.000Z'),
    items: [{ resourceId: 1, units: 1 }],
  },
];

let prisma;
let sendToCore;
let logSpy;

beforeEach(() => {
  prisma = {
    resource: {
      findMany: jest.fn(async () => resources),
    },
    booking: {
      findMany: jest.fn(async () => bookings),
    },
  };

  sendToCore = jest.fn(async () => ({
    id: 'test',
    ok: true,
    loaded: {
      resources: 2,
      bookings: 1,
    },
  }));

  logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  logSpy.mockRestore();
});

describe('Core startup synchronization', () => {
  test('loads resources and active bookings into Core', async () => {
    const result = await syncCore({
      prisma,
      sendToCore,
      coreTimeoutMs: 2500,
    });

    expect(prisma.resource.findMany).toHaveBeenCalledWith({
      orderBy: { id: 'asc' },
      select: {
        id: true,
        kind: true,
        units: true,
        restricted: true,
      },
    });

    const bookingQuery = prisma.booking.findMany.mock.calls[0][0];

    expect(bookingQuery.where.status).toEqual({
      in: ['BOOKED', 'PENDING'],
    });
    expect(bookingQuery.where.end.gt).toBeInstanceOf(Date);

    expect(sendToCore).toHaveBeenCalledWith(
      'LOAD',
      {
        resources,
        bookings: [
          {
            bookingId: 101,
            groupId: '7',
            slotStart: expect.any(Number),
            slotEnd: expect.any(Number),
            items: [{ resourceId: 1, units: 1 }],
            waitlist: false,
          },
        ],
      },
      { timeoutMs: 2500 },
    );

    expect(result).toEqual({
      resources: 2,
      bookings: 1,
    });
  });

  test('loads an empty booking list when there are no active bookings', async () => {
    prisma.booking.findMany.mockResolvedValueOnce([]);

    sendToCore.mockResolvedValueOnce({
      id: 'test',
      ok: true,
      loaded: {
        resources: 2,
        bookings: 0,
      },
    });

    await syncCore({ prisma, sendToCore });

    expect(sendToCore).toHaveBeenCalledWith(
      'LOAD',
      {
        resources,
        bookings: [],
      },
      { timeoutMs: 3000 },
    );
  });

  test('fails with 503 when Core rejects the LOAD request', async () => {
    sendToCore.mockResolvedValueOnce({
      id: 'test',
      ok: false,
      error: {
        code: 'BAD_REQUEST',
        message: 'LOAD rejected',
      },
    });

    await expect(syncCore({ prisma, sendToCore })).rejects.toMatchObject({
      code: 'CORE_UNAVAILABLE',
      status: 503,
    });
  });

  test('fails with 503 when Core does not confirm loaded counts', async () => {
    sendToCore.mockResolvedValueOnce({
      id: 'test',
      ok: true,
      loaded: {
        resources: 0,
        bookings: 0,
      },
    });

    await expect(syncCore({ prisma, sendToCore })).rejects.toMatchObject({
      code: 'CORE_UNAVAILABLE',
      status: 503,
    });
  });

  test('fails with 503 when the Core connection fails', async () => {
    sendToCore.mockRejectedValueOnce(
      new AppError('CORE_UNAVAILABLE', 503, 'Connection refused'),
    );

    await expect(syncCore({ prisma, sendToCore })).rejects.toMatchObject({
      code: 'CORE_UNAVAILABLE',
      status: 503,
    });
  });

  test('fails with 503 when the database query fails', async () => {
    prisma.resource.findMany.mockRejectedValueOnce(
      new Error('Database unavailable'),
    );

    await expect(syncCore({ prisma, sendToCore })).rejects.toMatchObject({
      code: 'CORE_UNAVAILABLE',
      status: 503,
    });

    expect(sendToCore).not.toHaveBeenCalled();
  });
});
