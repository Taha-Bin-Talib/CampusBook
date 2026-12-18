// Seed data from AGENTS.md 5.5. Safe to run more than once: resources are upserted by name,
// and users are only created if their email is not there yet (passwords are never overwritten).
import bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';

try {
  process.loadEnvFile();
} catch {
  /* use the real environment */
}

const prisma = new PrismaClient();

const RESOURCES = [
  { name: 'SST Lab 1', kind: 'LAB', units: 1, restricted: false },
  { name: 'SST Lab 2', kind: 'LAB', units: 1, restricted: false },
  { name: 'SST Lab 3', kind: 'LAB', units: 1, restricted: false },
  { name: 'Robotics Lab', kind: 'LAB', units: 1, restricted: true },
  { name: 'Projector', kind: 'EQUIPMENT', units: 5, restricted: false },
  { name: 'Arduino Kit', kind: 'EQUIPMENT', units: 12, restricted: false },
  { name: 'DSLR Camera', kind: 'EQUIPMENT', units: 3, restricted: false },
  { name: 'Laptop', kind: 'EQUIPMENT', units: 10, restricted: false },
];

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. Set it in backend/.env (see .env.example) and run the seed again.`);
    process.exit(1);
  }
  return value;
}

async function main() {
  const adminPassword = requireEnv('SEED_ADMIN_PASSWORD');
  const demoPassword = requireEnv('SEED_DEMO_PASSWORD');

  for (const r of RESOURCES) {
    await prisma.resource.upsert({
      where: { name: r.name },
      update: { kind: r.kind, units: r.units, restricted: r.restricted },
      create: r,
    });
  }

  const users = [
    { name: 'Admin', email: 'admin@umt.edu.pk', role: 'ADMIN', password: adminPassword },
    { name: 'Demo User', email: 'demo@umt.edu.pk', role: 'USER', password: demoPassword },
  ];
  for (const u of users) {
    const passwordHash = await bcrypt.hash(u.password, 10);
    await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: { name: u.name, email: u.email, role: u.role, passwordHash },
    });
  }

  const [resourceCount, userCount] = await Promise.all([prisma.resource.count(), prisma.user.count()]);
  console.log(`Seed done: ${resourceCount} resources, ${userCount} users.`);
}

main()
  .catch((e) => {
    console.error('Seed failed:', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
