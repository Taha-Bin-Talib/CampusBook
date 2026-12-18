import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';

const prisma = { resource: { findMany: jest.fn(), findUnique: jest.fn() } };
const coreUp = jest.fn(async () => ({ id: 'x', ok: true, status: 'PONG' }));

describe('app basics', () => {
  let errSpy;
  beforeEach(() => {
    errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => errSpy.mockRestore());

  test('GET /api/health says core up when PING works', async () => {
    const res = await request(createApp({ prisma, sendToCore: coreUp })).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, core: 'up' });
  });

  test('GET /api/health says core down when the core client fails', async () => {
    const down = jest.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const res = await request(createApp({ prisma, sendToCore: down })).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, core: 'down' });
  });

  test('GET /api/health still answers quickly if the core client never settles', async () => {
    const hang = jest.fn(() => new Promise(() => {}));
    const app = createApp({ prisma, sendToCore: hang, coreTimeoutMs: 50 });
    const started = Date.now();
    const res = await request(app).get('/api/health');
    expect(res.body).toEqual({ ok: true, core: 'down' });
    expect(Date.now() - started).toBeLessThan(1500);
  });

  test('unknown route gives 404 in the standard error format', async () => {
    const res = await request(createApp({ prisma, sendToCore: coreUp })).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(typeof res.body.error.message).toBe('string');
    expect(Array.isArray(res.body.error.details)).toBe(true);
  });

  test('malformed JSON body gives 400 VALIDATION_ERROR, not 500', async () => {
    const res = await request(createApp({ prisma, sendToCore: coreUp }))
      .post('/api/anything')
      .set('Content-Type', 'application/json')
      .send('{"broken": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('unexpected errors become a plain 500 with no stack trace or internal text', async () => {
    const boom = (_req, _res, next) => next(new Error('secret connection string'));
    const res = await request(createApp({ prisma, sendToCore: coreUp, requireAuth: boom })).get('/api/resources');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL');
    expect(JSON.stringify(res.body)).not.toMatch(/secret|stack|at /);
    expect(errSpy).toHaveBeenCalled();   // logged on the server instead
  });

  test('CORS allows only the configured frontend origin and answers preflight', async () => {
    const app = createApp({ prisma, sendToCore: coreUp, frontendOrigin: 'https://campusbook.example' });
    const res = await request(app).options('/api/resources');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('https://campusbook.example');
    expect(res.headers['access-control-allow-headers']).toMatch(/Authorization/);
  });
});
