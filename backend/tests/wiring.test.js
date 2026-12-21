// Checks that task 2.2 is wired into the real app: the auth routes are mounted and
// requireAuth protects /api/resources. No database or bookingd needed.
import { describe, expect, jest, test } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { requireAuth, signToken } from '../src/middleware/auth.js';

process.env.JWT_SECRET = 'wiring-test-secret';

const prisma = {
  resource: { findMany: jest.fn(async () => []), findUnique: jest.fn(async () => null) },
  user: { findUnique: jest.fn(async () => null), create: jest.fn() },
};
const sendToCore = jest.fn(async () => ({ ok: true, status: 'PONG' }));
const app = createApp({ prisma, sendToCore, requireAuth });

describe('auth wiring in createApp', () => {
  test('signup route is mounted (validation runs, not a 404)', async () => {
    const res = await request(app).post('/api/auth/signup').send({ email: 'x@gmail.com' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('login route is mounted', async () => {
    const res = await request(app).post('/api/auth/login').send({});
    expect(res.status).toBe(400);
  });

  test('/api/resources needs a token', async () => {
    const res = await request(app).get('/api/resources');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  test('/api/resources works with a valid token', async () => {
    const token = signToken({ id: 1, role: 'USER' });
    const res = await request(app).get('/api/resources').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  test('/api/health stays public', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
  });
});
