import { randomBytes, randomUUID } from 'node:crypto';

import { Client, escapeIdentifier } from 'pg';
import { afterAll, beforeAll } from 'vitest';

import { seed } from '../../prisma/seed.ts';
import { connections, migrate } from '../../scripts/database.ts';
import { createDatabase } from '../../src/db/client.js';

export function useTestDatabase(maxConnections: number) {
  const testName = 'vynqe_test_' + randomUUID().replaceAll('-', '');
  const admin = new Client({ connectionString: connections('postgres').owner });
  const { owner, runtime } = connections(testName);
  const setup = new Client({ connectionString: owner });
  const database = createDatabase(runtime, maxConnections);

  const credentials = {
    MOCK_ALIAS: 'test',
    DEMO_PASSWORD: randomBytes(32).toString('hex'),
    ALPHA_API_KEY: randomBytes(32).toString('hex'),
    BETA_API_KEY: randomBytes(32).toString('hex'),
  };

  let created = false;

  beforeAll(async () => {
    await admin.connect();
    await admin.query('CREATE DATABASE ' + escapeIdentifier(testName));
    created = true;

    migrate(testName);
    await setup.connect();
    await seed(owner, credentials);
    await seed(owner, credentials);
  });

  afterAll(async () => {
    try {
      await database.$disconnect();
      await setup.end();

      if (created) {
        await admin.query('DROP DATABASE ' + escapeIdentifier(testName));
      }
    } finally {
      await admin.end();
    }
  });

  return { setup, database, runtime, owner, credentials };
}
