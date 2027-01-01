import { createApp } from './app.js';
import { getPrisma } from './lib/prisma.js';
import { sendToCore } from './core/client.js';
import { requireAuth } from './middleware/auth.js';
import { syncCoreWithRetry } from './core/sync.js';
import { makeExpirer } from './lib/expire.js';

// Load backend/.env when it exists.
// On Render, environment variables are already provided.
try {
  process.loadEnvFile();
} catch {
  // No .env file, or an older Node version.
}

const port = Number(process.env.PORT) || 4000;
const coreTimeoutMs = Number(process.env.CORE_TIMEOUT_MS) || 3000;
const prisma = getPrisma();

async function startServer() {
  try {
    // Restore the Core store from PostgreSQL before accepting API requests.
    // Waits for bookingd if it is still starting (retries every 2 seconds).
    console.log('Synchronizing Core with the database...');

    await syncCoreWithRetry({
      prisma,
      sendToCore,
      coreTimeoutMs,
    });

    // Close PENDING/WAITLISTED bookings whose time has come: once now, then
    // every minute, and (at most every 10 s) before the admin queue or
    // My bookings is listed.
    const expireStale = makeExpirer({ prisma, sendToCore, coreTimeoutMs });
    const closed = await expireStale(true);
    if (closed) console.log(`Closed ${closed} request(s) whose time had passed.`);
    const expiryTimer = setInterval(() => expireStale(true), 60_000);
    expiryTimer.unref();

    // Start the API with M3 authentication enabled.
    const app = createApp({
      prisma,
      sendToCore,
      frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:3000',
      coreTimeoutMs,
      requireAuth,
      expireStale,
    });

    const server = app.listen(port, () => {
      console.log(`CampusBook API listening on port ${port}`);
    });

    function shutdown(signal) {
      console.log(`${signal} received, shutting down`);

      clearInterval(expiryTimer);
      server.close(async () => {
        await prisma.$disconnect();
        process.exit(0);
      });

      setTimeout(() => process.exit(1), 5000).unref();
    }

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    console.error('CampusBook API startup failed:', error.message);

    try {
      await prisma.$disconnect();
    } catch (disconnectError) {
      console.error('Database disconnect failed:', disconnectError.message);
    }

    process.exitCode = 1;
  }
}

startServer();
