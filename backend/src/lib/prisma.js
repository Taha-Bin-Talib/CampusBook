// One shared PrismaClient for the whole process (each client opens its own connection pool).
import { PrismaClient } from '@prisma/client';

let client;
export function getPrisma() {
  if (!client) client = new PrismaClient();
  return client;
}
