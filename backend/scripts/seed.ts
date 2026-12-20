import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { seed } from '../prisma/seed.ts';
import { connections } from './database.ts';

await seed(connections().owner, parseEnv(readFileSync('.env', 'utf8')));
