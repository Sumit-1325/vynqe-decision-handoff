import { Pool } from 'pg';
import { z } from 'zod';
import { createMock, modes } from './webhook.js';

const config = z
  .object({
    MOCK_CREDENTIAL: z.string().min(32),
    MOCK_MODE: z.enum(modes).default('accept'),
    PGPASSWORD: z.string().min(32),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  })
  .parse(process.env);

const pool = new Pool({ max: 8, connectionTimeoutMillis: 2000, query_timeout: 3000 });
pool.on('error', () => console.error('Receipt connection lost'));
const app = createMock(pool, config.MOCK_CREDENTIAL, () => config.MOCK_MODE);
const server = app.listen(config.PORT);
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => void pool.end()));
}
