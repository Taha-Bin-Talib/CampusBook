// Builds the Express app. Everything that talks to the outside world (database, core socket,
// auth middleware) is passed in, so tests can run without PostgreSQL or bookingd.
import express from 'express';
import { AppError, asyncHandler, notFound } from './lib/errors.js';
import { resourcesRouter } from './routes/resources.js';
import { createAuthRouter } from './routes/auth.js';

function corsMiddleware(allowedOrigin) {
  return (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  };
}

export function createApp(deps) {
  const {
    prisma,
    sendToCore,
    // M3's requireAuth (task 2.2), passed in from server.js. Tests may pass their own.
    requireAuth = (_req, _res, next) => next(),
    frontendOrigin = 'http://localhost:3000',
    coreTimeoutMs = 3000,
  } = deps;

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use(corsMiddleware(frontendOrigin));

  // Public. Always answers, never hangs: the core ping has its own short timeout.
  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      const limit = Math.min(coreTimeoutMs, 1000);
      let core = 'down';
      let timer;
      try {
        // The race guarantees an answer even if the core client never settles.
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('core ping timed out')), limit + 100);
        });
        const reply = await Promise.race([sendToCore('PING', {}, { timeoutMs: limit }), timeout]);
        if (reply && reply.ok === true) core = 'up';
      } catch {
        core = 'down';
      } finally {
        clearTimeout(timer);
      }
      res.json({ ok: true, core });
    }),
  );

  // Signup, login and /api/me (task 2.2). The router protects /api/me itself.
  app.use('/api', createAuthRouter(async () => prisma));

  app.use('/api/resources', requireAuth, resourcesRouter({ prisma, sendToCore, coreTimeoutMs }));

  app.use((_req, _res, next) => next(notFound('Route not found')));

  // One error handler: AppError and known body-parser errors become the 5.6 format;
  // anything else is logged on the server and answered as a plain 500 with no stack trace.
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return res
        .status(err.status)
        .json({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Request body is not valid JSON', details: [] },
      });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Request body is too large', details: [] },
      });
    }
    console.error('Unhandled error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL', message: 'Something went wrong on the server', details: [] },
    });
  });

  return app;
}
