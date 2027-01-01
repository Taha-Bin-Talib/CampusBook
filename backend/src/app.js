// Builds the Express app. Everything that talks to the outside world
// (database, core socket, auth middleware) is passed in.
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { AppError, asyncHandler, notFound } from './lib/errors.js';
import { resourcesRouter } from './routes/resources.js';
import { createAuthRouter } from './routes/auth.js';
import { bookingsRouter } from './routes/bookings.js';
import { adminRouter } from './routes/admin.js';
import { claimsRouter } from './routes/claims.js';

// Load the OpenAPI YAML documentation.
const openApiPath = fileURLToPath(
  new URL('../openapi.yaml', import.meta.url),
);
const openApiDocument = readFileSync(openApiPath, 'utf8');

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
    // M3's requireAuth is passed in from server.js. Tests may pass their own.
    requireAuth = (_req, _res, next) => next(),
    frontendOrigin = 'http://localhost:3000',
    coreTimeoutMs = 3000,
    // The clock for "in the past" and "14 days ahead" checks. Tests pass a fixed one.
    now = () => Date.now(),
    // Closes PENDING/WAITLISTED bookings whose time has come (lib/expire.js).
    // server.js passes one; tests leave it out.
    expireStale,
  } = deps;

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use(corsMiddleware(frontendOrigin));

  // Public interactive API documentation.
  app.get('/api/docs/openapi.yaml', (_req, res) => {
    res.type('application/yaml').send(openApiDocument);
  });

  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(undefined, {
      swaggerOptions: {
        url: '/api/docs/openapi.yaml',
      },
    }),
  );

  // Public health check.
  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      const limit = Math.min(coreTimeoutMs, 1000);
      let core = 'down';
      let timer;

      try {
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('core ping timed out')),
            limit + 100,
          );
        });

        const reply = await Promise.race([
          sendToCore('PING', {}, { timeoutMs: limit }),
          timeout,
        ]);

        if (reply && reply.ok === true) core = 'up';
      } catch {
        core = 'down';
      } finally {
        clearTimeout(timer);
      }

      res.json({ ok: true, core });
    }),
  );

  // Signup, login and /api/me (M3). The router protects /api/me itself.
  app.use('/api', createAuthRouter(async () => prisma));

  // Protected API routes.
  app.use(
    '/api/resources',
    requireAuth,
    resourcesRouter({ prisma, sendToCore, coreTimeoutMs }),
  );

  app.use(
    '/api/bookings',
    requireAuth,
    bookingsRouter({ prisma, sendToCore, coreTimeoutMs, now, expireStale }),
  );

  app.use(
    '/api/claims',
    requireAuth,
    claimsRouter({ prisma, sendToCore, coreTimeoutMs, now }),
  );

  app.use(
    '/api/admin',
    requireAuth,
    adminRouter({ prisma, sendToCore, coreTimeoutMs, now, expireStale }),
  );

  // Route not found.
  app.use((_req, _res, next) => next(notFound('Route not found')));

  // Central error handler.
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return res
        .status(err.status)
        .json({
          error: {
            code: err.code,
            message: err.message,
            details: err.details,
          },
        });
    }

    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request body is not valid JSON',
          details: [],
        },
      });
    }

    if (err && err.type === 'entity.too.large') {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request body is too large',
          details: [],
        },
      });
    }

    console.error('Unhandled error:', err);

    res.status(500).json({
      error: {
        code: 'INTERNAL',
        message: 'Something went wrong on the server',
        details: [],
      },
    });
  });

  return app;
}
