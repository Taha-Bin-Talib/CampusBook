// Owner: M1 work, done by Talha Irfan (task 3.4). Tests for POST /api/claims.
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AppError } from '../src/lib/errors.js';

const USER = { id: 7, name: 'Test User', email: 'test@umt.edu.pk', role: 'USER' };
const START = '2027-01-05T03:00:00.000Z'; // 08:00 Pakistan time
const END = '2027-01-05T04:00:00.000Z';
const KITS = { id: 6, kind: 'EQUIPMENT' };
const CAMERAS = { id: 7, kind: 'EQUIPMENT' };
const LAB = { id: 1, kind: 'LAB' };
const ALL = [KITS, CAMERAS, LAB];

let prisma;
let core;

function makeApp(user = USER) {
  return createApp({
    now: () => Date.parse('2027-01-01T00:00:00Z'), // fixed clock: the dates below are in the future
    prisma,
    sendToCore: core,
    requireAuth: (req, _res, next) => {
      if (user) req.user = user;
      next();
    },
  });
}

beforeEach(() => {
  prisma = {
    resource: {
      findMany: jest.fn(async ({ where }) => ALL.filter((r) => where.id.in.includes(r.id))),
    },
    claim: {
      create: jest.fn(async ({ data }) => ({ id: 31, ...data })),
    },
  };
  core = jest.fn(async () => ({ ok: true, status: 'CLAIMED' }));
});

const post = (body, user) => request(makeApp(user)).post('/api/claims').send(body);

describe('POST /api/claims', () => {
  test('sends the claim to the core, saves it and returns 201 CLAIMED', async () => {
    const res = await post({
      start: START,
      end: END,
      max: [{ resourceId: 6, units: 2 }, { resourceId: 7, units: 1 }, { resourceId: 6, units: 1 }],
    });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('CLAIMED');
    expect(res.body.claim.id).toBe(31);
    expect(core).toHaveBeenCalledWith(
      'CLAIM',
      {
        groupId: '7',
        slotStart: expect.any(Number),
        slotEnd: expect.any(Number),
        max: [{ resourceId: 6, units: 3 }, { resourceId: 7, units: 1 }], // repeated pools combined
      },
      expect.any(Object),
    );
    const sent = core.mock.calls[0][1];
    expect(sent.slotEnd - sent.slotStart).toBe(2); // one hour = two 30-minute slots
    expect(prisma.claim.create).toHaveBeenCalledWith({
      data: {
        userId: 7,
        start: new Date(START),
        end: new Date(END),
        max: [{ resourceId: 6, units: 3 }, { resourceId: 7, units: 1 }],
      },
    });
  });

  test('a claim beyond the pool capacity is refused with 409', async () => {
    core.mockResolvedValueOnce({ ok: true, status: 'REFUSED', reason: 'INSUFFICIENT_UNITS' });

    const res = await post({ start: START, end: END, max: [{ resourceId: 6, units: 99 }] });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(res.body.error.message).toBe('That is more units than the pool has.');
    expect(res.body.error.details[0].message).toBe('INSUFFICIENT_UNITS');
    expect(prisma.claim.create).not.toHaveBeenCalled();
  });

  test('an unsafe claim (Banker\u2019s algorithm) is refused with 409', async () => {
    core.mockResolvedValueOnce({ ok: true, status: 'REFUSED', reason: 'UNSAFE_STATE' });

    const res = await post({ start: START, end: END, max: [{ resourceId: 6, units: 8 }] });

    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/deadlock/);
    expect(prisma.claim.create).not.toHaveBeenCalled();
  });

  test('labs cannot be claimed', async () => {
    const res = await post({ start: START, end: END, max: [{ resourceId: 1, units: 1 }] });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(core).not.toHaveBeenCalled();
  });

  test('an unknown pool returns 404', async () => {
    const res = await post({ start: START, end: END, max: [{ resourceId: 99, units: 1 }] });

    expect(res.status).toBe(404);
    expect(core).not.toHaveBeenCalled();
  });

  test.each([
    ['no pools', { start: START, end: END, max: [] }],
    ['zero units', { start: START, end: END, max: [{ resourceId: 6, units: 0 }] }],
    ['end before start', { start: END, end: START, max: [{ resourceId: 6, units: 1 }] }],
    ['not on a 30-minute boundary', { start: '2027-01-05T03:10:00.000Z', end: END, max: [{ resourceId: 6, units: 1 }] }],
    ['an unknown field', { start: START, end: END, max: [{ resourceId: 6, units: 1 }], extra: true }],
  ])('invalid claim (%s) returns 400', async (_name, body) => {
    const res = await post(body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(core).not.toHaveBeenCalled();
  });

  test('core unavailable returns 503', async () => {
    core.mockRejectedValueOnce(new AppError('CORE_UNAVAILABLE', 503, 'Core is unavailable'));

    const res = await post({ start: START, end: END, max: [{ resourceId: 6, units: 1 }] });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('CORE_UNAVAILABLE');
    expect(prisma.claim.create).not.toHaveBeenCalled();
  });

  test('without a logged-in user returns 401', async () => {
    const res = await post({ start: START, end: END, max: [{ resourceId: 6, units: 1 }] }, null);

    expect(res.status).toBe(401);
    expect(core).not.toHaveBeenCalled();
  });
});
