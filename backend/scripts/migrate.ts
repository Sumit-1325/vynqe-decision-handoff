import { randomBytes } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { localSettings, migrate } from './database.ts';

// Upgrade existing local installations without rotating any existing secret.
if (!('MOCK_DB_PASSWORD' in parseEnv(readFileSync('.env', 'utf8')))) {
  appendFileSync('.env', '\nMOCK_DB_PASSWORD=' + randomBytes(32).toString('hex') + '\n');
}

await migrate(localSettings().POSTGRES_DB);
