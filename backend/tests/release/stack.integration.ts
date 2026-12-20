import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import express, { type Express } from 'express';
import { Pool } from 'pg';
import request from 'supertest';
import { expect, it, vi } from 'vitest';
import { connections } from '../../scripts/database.ts';
import { createApp } from '../../src/app.js';
import { environmentSchemas } from '../../src/config/env.schema.js';
import { startPublisher } from '../../src/jobs/publisher.js';
import { createLogger } from '../../src/logging/logger.js';
import { apiRoutes } from '../../src/routes/api.routes.js';
import { useTestDatabase } from '../db/test-database.js';
import { isolatedRedis, launchWorker, portOf } from './processes.js';

const load = createRequire(import.meta.url);
const { createMock } = load('../../../mock/dist/src/webhook.js') as {
  createMock: (pool: Pool, secret: string, mode: () => string) => Express;
};
const { runJourneys } = load('../../../frontend/e2e/release.mjs') as {
  runJourneys: (input: {
    port: number;
    sandbox: string;
    password: string;
    approved: string;
    rejected: string;
    pending: string;
  }) => Promise<void>;
};
const { runOnboarding } = load('../../../frontend/e2e/onboarding.mjs') as {
  runOnboarding: (input: { port: number; sandbox: string; password: string }) => Promise<void>;
};
const { setup, database, credentials, runtime } = useTestDatabase(8);
const origin = 'http://localhost:8080';
const secret = randomBytes(32).toString('hex');
let logs = '';
const write = (chunk: string) => {
  logs += chunk;
};
const logger = createLogger('release', 'info', { write });
const settings = environmentSchemas.api.parse({
  DATABASE_URL: runtime,
  REDIS_URL: 'redis://localhost',
  APP_ORIGIN: origin,
  MOCK_ALIAS: 'test',
  JWT_SECRET: randomBytes(32).toString('hex'),
  JWT_ISSUER: 'test',
  JWT_AUDIENCE: 'browser',
  LOGIN_LIMIT: 100,
});
const api = createApp(
  'api',
  async () => ({ postgres: true, redis: true }),
  logger,
  apiRoutes(database, settings),
);
const base = '/api/v1/decisions';

async function submit(): Promise<string> {
  const response = await request(api)
    .post(base)
    .set('X-API-Key', credentials.ALPHA_API_KEY)
    .send({
      customer_ref: 'C1001',
      decision: 'nudge',
      reason_codes: ['TEST'],
      recommended_action: 'SEND',
    })
    .expect(201);
  return response.body.decision_id;
}

async function approve(token: string): Promise<string> {
  const id = await submit();
  const response = await request(api)
    .post(base + '/' + id + '/approve')
    .auth(token, { type: 'bearer' })
    .send({})
    .expect(202);
  return response.body.action_id;
}

async function serveBrowser(run: (port: number, sandbox: string) => Promise<void>) {
  const sandbox = randomUUID();
  const site = express();
  site.use((req, res, next) => {
    res.set('X-Release-Sandbox', sandbox);
    if (req.path.startsWith('/api/')) return api(req, res);
    next();
  });
  site.use(express.static(resolve('../frontend/dist')));
  site.use((_req, res) => res.sendFile(resolve('../frontend/dist/index.html')));
  const server = site.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    await run(portOf(server), sandbox);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

it('registers an organization and invites a manager in a separate browser session', async () => {
  await serveBrowser((port, sandbox) =>
    runOnboarding({ port, sandbox, password: credentials.DEMO_PASSWORD }),
  );
});

async function checkBrowser() {
  await serveBrowser(async (port, sandbox) => {
    const approved = await submit();
    const rejected = await submit();
    await runJourneys({
      port,
      sandbox,
      password: credentials.DEMO_PASSWORD,
      approved,
      rejected,
      pending: await submit(),
    });
    const actions = await setup.query(
      'SELECT decision_id,status FROM actions WHERE decision_id IN ($1,$2)',
      [approved, rejected],
    );
    expect(actions.rows).toEqual([{ decision_id: approved, status: 'HANDOFF_ACCEPTED' }]);
  });
}

async function waitForAction(id: string, status: string, timeout = 30000) {
  return vi.waitFor(
    async () => {
      const result = await setup.query(
        `
      SELECT a.status, a.receipt_id, m.acknowledgement->>'receipt_id' AS original
      FROM actions a LEFT JOIN mock.mock_receipts m ON m.action_id=a.id
      WHERE a.id=$1`,
        [id],
      );
      expect(result.rows).toHaveLength(1);
      const row = result.rows[0];
      expect(row.status).toBe(status);
      if (status === 'PROCESSING') expect(row.original).toBeTruthy();
      if (status === 'HANDOFF_ACCEPTED') {
        expect(row.receipt_id).toBeTruthy();
        expect(row.receipt_id).toBe(row.original);
      }
      return row;
    },
    { timeout, interval: 200 },
  );
}

it('reviews through Chrome and recovers from Redis downtime and a killed worker', async () => {
  const redis = await isolatedRedis();
  const pool = new Pool({ connectionString: connections(new URL(runtime).pathname.slice(1)).mock });
  let mode = 'accept';
  const server = createMock(pool, secret, () => mode).listen(0, '127.0.0.1');
  const calls = new Map<string, number>();
  server.on('request', (req) => {
    const id = String(req.headers['idempotency-key']);
    calls.set(id, (calls.get(id) ?? 0) + 1);
  });
  const publisher = startPublisher(database, redis.url, logger);
  const start = () => launchWorker(runtime, redis.url, portOf(server), secret, write);
  let kill: (() => Promise<void>) | undefined;
  try {
    await once(server, 'listening');
    kill = await start();
    await checkBrowser();
    const login = await request(api)
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email: 'manager@alpha.test', password: credentials.DEMO_PASSWORD })
      .expect(200);
    const token = login.body.access_token;
    redis.stop();
    const pending = await approve(token);
    await waitForAction(pending, 'PENDING_DISPATCH');
    expect(calls.has(pending)).toBe(false);
    redis.start();
    await waitForAction(pending, 'HANDOFF_ACCEPTED');
    expect(calls.get(pending)).toBe(1);

    // The receiver commits before replying. Kill the sender in this exact window.
    mode = 'timeout_once';
    const interrupted = await approve(token);
    const saved = await waitForAction(interrupted, 'PROCESSING');
    expect(saved.receipt_id).toBeNull();
    await kill();
    mode = 'accept';
    kill = await start();
    const replay = await waitForAction(interrupted, 'HANDOFF_ACCEPTED', 100000);
    expect(replay.receipt_id).toBe(saved.original);
    expect(calls.get(interrupted)).toBe(2);
    const privateValues = [
      credentials.ALPHA_API_KEY,
      credentials.DEMO_PASSWORD,
      secret,
      runtime,
      settings.JWT_SECRET,
      token,
    ];
    expect(privateValues.some((value) => logs.includes(value))).toBe(false);
  } finally {
    server.close();
    server.closeAllConnections();
    try {
      await Promise.all([kill?.(), publisher.close(), pool.end()]);
    } finally {
      redis.remove();
    }
  }
});
