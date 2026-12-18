import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AppError } from '../src/lib/errors.js';
import { toSlot } from '../src/lib/slots.js';

const LAB = { id: 1, name: 'SST Lab 1', kind: 'LAB', units: 1, restricted: false, location: null };

// A fake core: QUERY returns every slot in [slotStart, slotEnd) with 1 unit free.
function fakeCore() {
  return jest.fn(async (op, fields) => {
    if (op !== 'QUERY') return { ok: true };
    const slots = [];
    for (let n = fields.slotStart; n < fields.slotEnd; n += 1) slots.push({ slot: n, free: 1 });
    return { id: 'q', ok: true, slots };
  });
}

let prisma;
beforeEach(() => {
  prisma = {
    resource: {
      findMany: jest.fn(async () => [LAB, { ...LAB, id: 5, name: 'Projector', kind: 'EQUIPMENT', units: 5 }]),
      findUnique: jest.fn(async ({ where }) => (where.id === 1 ? LAB : null)),
    },
  };
});

describe('GET /api/resources', () => {
  test('returns { resources: [...] } with the 5.6 fields', async () => {
    const res = await request(createApp({ prisma, sendToCore: fakeCore() })).get('/api/resources');
    expect(res.status).toBe(200);
    expect(res.body.resources).toHaveLength(2);
    expect(Object.keys(res.body.resources[0]).sort()).toEqual(
      ['id', 'kind', 'location', 'name', 'restricted', 'units'],
    );
  });

  test('is protected when a requireAuth middleware is supplied', async () => {
    const deny = (_req, _res, next) => next(new AppError('UNAUTHENTICATED', 401, 'Please log in'));
    const res = await request(createApp({ prisma, sendToCore: fakeCore(), requireAuth: deny })).get('/api/resources');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
    expect(prisma.resource.findMany).not.toHaveBeenCalled();
  });
});

describe('GET /api/resources/:id/availability', () => {
  test('asks the core once per day for 08:00-20:00 PKT and returns ISO slots', async () => {
    const core = fakeCore();
    const res = await request(createApp({ prisma, sendToCore: core })).get(
      '/api/resources/1/availability?from=2026-01-05&days=2',
    );
    expect(res.status).toBe(200);
    expect(res.body.resourceId).toBe(1);
    expect(res.body.slots).toHaveLength(48);                       // 2 days x 24 half-hours
    expect(res.body.slots[0]).toEqual({
      start: '2026-01-05T03:00:00.000Z',                           // 08:00 PKT
      end: '2026-01-05T03:30:00.000Z',
      free: 1,
    });
    expect(res.body.slots[23].end).toBe('2026-01-05T15:00:00.000Z'); // 20:00 PKT
    expect(core).toHaveBeenCalledTimes(2);
    expect(core.mock.calls[0][0]).toBe('QUERY');
    expect(core.mock.calls[0][1]).toEqual({
      resourceId: 1,
      slotStart: toSlot('2026-01-05T03:00:00Z'),
      slotEnd: toSlot('2026-01-05T15:00:00Z'),
    });
  });

  test('defaults to 7 days starting today when no query is given', async () => {
    const core = fakeCore();
    const res = await request(createApp({ prisma, sendToCore: core })).get('/api/resources/1/availability');
    expect(res.status).toBe(200);
    expect(core).toHaveBeenCalledTimes(7);
    expect(res.body.slots).toHaveLength(7 * 24);
  });

  test('passes the core free-unit counts through', async () => {
    const core = jest.fn(async (_op, f) => ({
      ok: true,
      slots: [{ slot: f.slotStart, free: 3 }],
    }));
    const res = await request(createApp({ prisma, sendToCore: core })).get(
      '/api/resources/1/availability?from=2026-01-05&days=1',
    );
    expect(res.body.slots).toHaveLength(1);
    expect(res.body.slots[0].free).toBe(3);
  });

  test('unknown resource gives 404 NOT_FOUND and never asks the core', async () => {
    const core = fakeCore();
    const res = await request(createApp({ prisma, sendToCore: core })).get('/api/resources/999/availability');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(core).not.toHaveBeenCalled();
  });

  test.each([
    ['/api/resources/abc/availability', 'non-numeric id'],
    ['/api/resources/1/availability?from=2026-13-45', 'impossible date'],
    ['/api/resources/1/availability?from=05-01-2026', 'wrong date format'],
    ['/api/resources/1/availability?days=0', 'days too small'],
    ['/api/resources/1/availability?days=15', 'days too large'],
    ['/api/resources/1/availability?days=abc', 'days not a number'],
  ])('%s (%s) gives 400 VALIDATION_ERROR', async (url) => {
    const res = await request(createApp({ prisma, sendToCore: fakeCore() })).get(url);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message.length).toBeGreaterThan(0);
  });

  test('core down gives 503 CORE_UNAVAILABLE', async () => {
    const down = jest.fn(async () => {
      throw new AppError('CORE_UNAVAILABLE', 503, 'core is not answering');
    });
    const res = await request(createApp({ prisma, sendToCore: down })).get('/api/resources/1/availability?days=1');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('CORE_UNAVAILABLE');
  });

  test('core that has not loaded the resource gives 503, not 500', async () => {
    const core = jest.fn(async () => ({ ok: false, error: { code: 'UNKNOWN_RESOURCE', message: 'no such resource' } }));
    const res = await request(createApp({ prisma, sendToCore: core })).get('/api/resources/1/availability?days=1');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('CORE_UNAVAILABLE');
  });
});
