import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const BCRYPT_COST = 10;
const EMAIL_DOMAIN = '@umt.edu.pk';

// bcrypt only reads the first 72 bytes, so longer passwords are rejected instead of silently cut.
const MAX_PASSWORD_BYTES = 72;

export const signupSchema = z.object({
  name: z.string({ required_error: 'name is required' }).trim().min(1, 'name is required').max(100, 'name is too long'),
  email: z
    .string({ required_error: 'email is required' })
    .trim()
    .toLowerCase()
    .email('email is not valid')
    .refine((e) => e.endsWith(EMAIL_DOMAIN), `email must end in ${EMAIL_DOMAIN}`),
  password: z
    .string({ required_error: 'password is required' })
    .min(8, 'password must be at least 8 characters')
    .refine((p) => Buffer.byteLength(p) <= MAX_PASSWORD_BYTES, `password must be at most ${MAX_PASSWORD_BYTES} bytes`),
});

export const loginSchema = z.object({
  email: z.string({ required_error: 'email is required' }).trim().toLowerCase().min(1, 'email is required'),
  password: z.string({ required_error: 'password is required' }).min(1, 'password is required'),
});

// Express 4 does not catch rejected promises, so async handlers are wrapped to pass errors on.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Never send passwordHash to a client.
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

// A real bcrypt hash of a throwaway string. When the email is unknown we still run one
// comparison against it, so "no such user" and "wrong password" take about the same time.
let dummyHashPromise;
const dummyHash = () => (dummyHashPromise ??= bcrypt.hash('not-a-real-password', BCRYPT_COST));

const WRONG_LOGIN = 'Incorrect email or password.';

// getPrisma is a function so tests can pass a fake database.
export function createAuthRouter(getPrisma) {
  const router = Router();

  router.post(
    '/auth/signup',
    validate(signupSchema),
    wrap(async (req, res) => {
      const prisma = await getPrisma();
      const { name, email, password } = req.body;

      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        throw new AppError('CONFLICT', 409, 'An account with this email already exists.');
      }

      const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
      let user;
      try {
        // role is never read from the request: every signup is a normal USER.
        user = await prisma.user.create({ data: { name, email, passwordHash, role: 'USER' } });
      } catch (err) {
        // Two signups with the same email at the same moment: the unique index decides.
        if (err && err.code === 'P2002') {
          throw new AppError('CONFLICT', 409, 'An account with this email already exists.');
        }
        throw err;
      }
      res.status(201).json({ user: publicUser(user), token: signToken(user) });
    }),
  );

  router.post(
    '/auth/login',
    validate(loginSchema),
    wrap(async (req, res) => {
      const prisma = await getPrisma();
      const { email, password } = req.body;

      const user = await prisma.user.findUnique({ where: { email } });
      const hash = user ? user.passwordHash : await dummyHash();
      const matches = await bcrypt.compare(password, hash);
      if (!user || !matches) {
        throw new AppError('UNAUTHENTICATED', 401, WRONG_LOGIN);
      }
      res.status(200).json({ user: publicUser(user), token: signToken(user) });
    }),
  );

  router.get(
    '/me',
    requireAuth,
    wrap(async (req, res) => {
      const prisma = await getPrisma();
      const user = await prisma.user.findUnique({ where: { id: req.user.id } });
      if (!user) {
        // The token is valid but the account was deleted.
        throw new AppError('UNAUTHENTICATED', 401, 'This account no longer exists.');
      }
      res.status(200).json({ user: publicUser(user) });
    }),
  );

  return router;
}

// The router the app mounts: app.use('/api', authRouter). Prisma is loaded on first request.
export default createAuthRouter(async () => {
  const mod = await import('../lib/prisma.js');
  return mod.default ?? mod.prisma;
});
