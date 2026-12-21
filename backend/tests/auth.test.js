import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import { beforeEach, describe, expect, test } from '@jest/globals';
import { AppError } from '../src/lib/errors.js';
import { createAuthRouter } from '../src/routes/auth.js';
import { requireAuth, requireAdmin, signToken } from '../src/middleware/auth.js';

process.env.JWT_SECRET = 'test-secret';

// A tiny in-memory stand-in for Prisma's user table, so these tests need no database.
function makeFakePrisma() {
  const users = [];
  let nextId = 1;
  return {
    users,
    user: {
      findUnique: async ({ where }) =>
        users.find((u) => (where.email !== undefined ? u.email === where.email : u.id === where.id)) ?? null,
      create: async ({ data }) => {
        const user = { id: nextId++, createdAt: new Date(), ...data };
        users.push(user);
        return user;
      },
    },
  };
}

// The app is built like M2's app.js will build it: JSON parsing, routes, then one error handler
// that produces the 5.6 error format.
function makeApp(prisma) {
  const app = express();
  app.use(express.json());
  app.use('/api', createAuthRouter(async () => prisma));
  app.get('/api/protected', requireAuth, (req, res) => res.json({ user: req.user }));
  app.get('/api/admin-only', requireAuth, requireAdmin, (req, res) => res.json({ ok: true }));
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    }
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong.', details: [] } });
  });
  return app;
}

const good = { name: 'Ali Khan', email: 'ali@umt.edu.pk', password: 'password123' };

let prisma;
let app;
beforeEach(() => {
  prisma = makeFakePrisma();
  app = makeApp(prisma);
});

describe('POST /api/auth/signup', () => {
  test('creates a USER, returns 201 with user and token, never the hash', async () => {
    const res = await request(app).post('/api/auth/signup').send(good);
    expect(res.status).toBe(201);
    expect(res.body.user).toEqual({ id: 1, name: 'Ali Khan', email: 'ali@umt.edu.pk', role: 'USER' });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password123/);
    const payload = jwt.verify(res.body.token, 'test-secret');
    expect(payload.sub).toBe('1');
    expect(payload.role).toBe('USER');
    expect(payload.exp - payload.iat).toBe(7 * 24 * 60 * 60);
  });

  test('stores a bcrypt hash, not the password', async () => {
    await request(app).post('/api/auth/signup').send(good);
    const stored = prisma.users[0].passwordHash;
    expect(stored).not.toBe(good.password);
    expect(await bcrypt.compare(good.password, stored)).toBe(true);
    expect(stored.startsWith('$2b$10$')).toBe(true); // cost 10
  });

  test('non-UMT email gives 400 VALIDATION_ERROR naming the field', async () => {
    const res = await request(app).post('/api/auth/signup').send({ ...good, email: 'ali@gmail.com' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].field).toBe('email');
    expect(res.body.error.message).toMatch(/umt\.edu\.pk/);
    expect(prisma.users).toHaveLength(0);
  });

  test('password shorter than 8 characters gives 400', async () => {
    const res = await request(app).post('/api/auth/signup').send({ ...good, password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('password');
  });

  test('missing fields give 400 with one detail per field', async () => {
    const res = await request(app).post('/api/auth/signup').send({});
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field).sort()).toEqual(['email', 'name', 'password']);
  });

  test('wrong types give 400, not a crash', async () => {
    const res = await request(app).post('/api/auth/signup').send({ name: 5, email: [], password: {} });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('duplicate email gives 409 CONFLICT', async () => {
    await request(app).post('/api/auth/signup').send(good);
    const res = await request(app).post('/api/auth/signup').send(good);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  test('email is case-insensitive: the same address in capitals is a duplicate', async () => {
    await request(app).post('/api/auth/signup').send(good);
    const res = await request(app).post('/api/auth/signup').send({ ...good, email: '  ALI@UMT.EDU.PK ' });
    expect(res.status).toBe(409);
  });

  test('a unique-index race (Prisma P2002) also gives 409', async () => {
    prisma.user.create = async () => {
      throw Object.assign(new Error('unique'), { code: 'P2002' });
    };
    const res = await request(app).post('/api/auth/signup').send(good);
    expect(res.status).toBe(409);
  });

  test('a role in the request body is ignored', async () => {
    const res = await request(app).post('/api/auth/signup').send({ ...good, role: 'ADMIN' });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('USER');
    expect(prisma.users[0].role).toBe('USER');
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await request(app).post('/api/auth/signup').send(good);
  });

  test('correct credentials give 200 with user and a working token', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: good.email, password: good.password });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(good.email);
    const me = await request(app).get('/api/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.status).toBe(200);
  });

  test('wrong password gives 401 with a clear message', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: good.email, password: 'wrong-password' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
    expect(res.body.error.message).toBe('Incorrect email or password.');
  });

  test('unknown email gives the same 401 message (does not reveal which emails exist)', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'nobody@umt.edu.pk', password: 'whatever123' });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Incorrect email or password.');
  });

  test('missing password gives 400', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: good.email });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('password');
  });
});

describe('requireAuth', () => {
  test('no token gives 401 UNAUTHENTICATED', async () => {
    const res = await request(app).get('/api/protected');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  test('garbage token gives 401', async () => {
    const res = await request(app).get('/api/protected').set('Authorization', 'Bearer not.a.token');
    expect(res.status).toBe(401);
  });

  test('wrong scheme gives 401', async () => {
    const token = signToken({ id: 1, role: 'USER' });
    const res = await request(app).get('/api/protected').set('Authorization', `Token ${token}`);
    expect(res.status).toBe(401);
  });

  test('token signed with another secret gives 401', async () => {
    const forged = jwt.sign({ sub: '1', role: 'ADMIN' }, 'some-other-secret');
    const res = await request(app).get('/api/protected').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  test('unsigned "alg: none" token gives 401', async () => {
    const none = jwt.sign({ sub: '1', role: 'ADMIN' }, '', { algorithm: 'none' });
    const res = await request(app).get('/api/protected').set('Authorization', `Bearer ${none}`);
    expect(res.status).toBe(401);
  });

  test('expired token gives 401 with a "log in again" message', async () => {
    const expired = jwt.sign({ sub: '1', role: 'USER' }, 'test-secret', { expiresIn: -10 });
    const res = await request(app).get('/api/protected').set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/expired/i);
  });

  test('valid token sets req.user with a numeric id', async () => {
    const token = signToken({ id: 7, role: 'USER' });
    const res = await request(app).get('/api/protected').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({ id: 7, role: 'USER' });
  });

  test('a missing JWT_SECRET is a 500 INTERNAL, not a pass', async () => {
    const token = signToken({ id: 1, role: 'USER' });
    const saved = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;
    const res = await request(app).get('/api/protected').set('Authorization', `Bearer ${token}`);
    process.env.JWT_SECRET = saved;
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL');
  });
});

describe('requireAdmin', () => {
  test('a normal user gets 403 FORBIDDEN', async () => {
    const token = signToken({ id: 2, role: 'USER' });
    const res = await request(app).get('/api/admin-only').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test('an admin gets 200', async () => {
    const token = signToken({ id: 1, role: 'ADMIN' });
    const res = await request(app).get('/api/admin-only').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  test('no token gets 401, not 403', async () => {
    const res = await request(app).get('/api/admin-only');
    expect(res.status).toBe(401);
  });
});

describe('GET /api/me', () => {
  test('returns the logged-in user', async () => {
    const signup = await request(app).post('/api/auth/signup').send(good);
    const res = await request(app).get('/api/me').set('Authorization', `Bearer ${signup.body.token}`);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(good.email);
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  test('a valid token for a deleted account gives 401', async () => {
    const token = signToken({ id: 99, role: 'USER' });
    const res = await request(app).get('/api/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  test('no token gives 401', async () => {
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(401);
  });
});
