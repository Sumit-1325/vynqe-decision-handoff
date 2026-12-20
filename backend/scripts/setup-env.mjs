import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const source = readFileSync('.env.example', 'utf8');
const demo = process.argv.includes('--demo');
const config = source.replace(
  /^([A-Z_]+)=(?=\r?$)/gm,
  (_, key) => {
    if (demo && key === 'DEMO_PASSWORD') return 'DEMO_PASSWORD=VynqeDemo2026';

    return key + '=' + randomBytes(32).toString('hex');
  },
);

writeFileSync('.env', config, { flag: 'wx', mode: 0o600 });
