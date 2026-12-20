import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../generated/prisma/client.js';

export function createDatabase(connectionString: string, maxConnections = 10) {
  const adapter = new PrismaPg({
    connectionString,
    max: maxConnections,
    connectionTimeoutMillis: 3_000,
  });

  return new PrismaClient({ adapter });
}
