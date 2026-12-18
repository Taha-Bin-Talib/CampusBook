import { createApp } from './app.js';
import { getPrisma } from './lib/prisma.js';
import { sendToCore } from './core/client.js';

// Load backend/.env when it exists (Node 20.12+). On Render the variables are already set.
try {
  process.loadEnvFile();
} catch {
  /* no .env file, or an older Node: use the real environment */
}

const port = Number(process.env.PORT) || 4000;
const prisma = getPrisma();

const app = createApp({
  prisma,
  sendToCore,
  frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:3000',
  coreTimeoutMs: Number(process.env.CORE_TIMEOUT_MS) || 3000,
  // requireAuth: pass M3's middleware here after task 2.2 is merged.
});

const server = app.listen(port, () => {
  console.log(`CampusBook API listening on port ${port}`);
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();   // do not hang forever
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
