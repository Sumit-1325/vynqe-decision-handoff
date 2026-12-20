import { argon2id, hash } from 'argon2';
import { Client } from 'pg';
import { z } from 'zod';

import { hashIngestionKey, ingestionKey } from '../src/services/ingestion-key.ts';

const seedSettings = z.object({
  DEMO_PASSWORD: z
    .string()
    .max(1024)
    .refine((value) => value.trim().length >= 8),
  ALPHA_API_KEY: ingestionKey,
  BETA_API_KEY: ingestionKey,
  MOCK_ALIAS: z.string().min(1),
});

const accounts = [
  ['Alpha Admin', 'admin@alpha.test', 'ORG_ADMIN', 'alpha'],
  ['Alpha Manager', 'manager@alpha.test', 'MANAGER', 'alpha'],
  ['Alpha Viewer', 'viewer@alpha.test', 'VIEWER', 'alpha'],
  ['Beta Manager', 'manager@beta.test', 'MANAGER', 'beta'],
  ['Platform Admin', 'platform@vynqe.test', 'SUPER_ADMIN', null],
] as const;

export async function seed(connectionString: string, env: NodeJS.ProcessEnv) {
  const result = seedSettings.safeParse(env);

  if (!result.success) {
    throw new Error('Check DEMO_PASSWORD, ALPHA_API_KEY, BETA_API_KEY and MOCK_ALIAS');
  }

  const settings = result.data;
  if (settings.ALPHA_API_KEY === settings.BETA_API_KEY) {
    throw new Error('Each organization requires a distinct ingestion key');
  }

  const client = new Client({ connectionString });

  await client.connect();

  try {
    await client.query('BEGIN');

    for (const [slug, name, key] of [
      ['alpha', 'Alpha Retail', settings.ALPHA_API_KEY],
      ['beta', 'Beta Foods', settings.BETA_API_KEY],
    ] as const) {
      await client.query(
        `INSERT INTO organizations (slug, name, ingestion_key_hash)
         VALUES ($1, $2, $3) ON CONFLICT (slug) DO NOTHING`,
        [slug, name, hashIngestionKey(key)],
      );

      await client.query(
        `INSERT INTO webhook_configs (organization_id, version, alias, secret_ref)
         SELECT id, 1, $2, 'MOCK_CREDENTIAL' FROM organizations WHERE slug = $1
         ON CONFLICT (organization_id, version) DO NOTHING`,
        [slug, settings.MOCK_ALIAS],
      );
    }

    for (const [name, email, role, slug] of accounts) {
      const passwordHash = await hash(settings.DEMO_PASSWORD, { type: argon2id });

      await client.query(
        `INSERT INTO users (name, email, role, organization_id, password_hash)
         VALUES ($1, $2, $3, (SELECT id FROM organizations WHERE slug = $4), $5)
         ON CONFLICT (email) DO NOTHING`,
        [name, email, role, slug, passwordHash],
      );
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}
