import { execFileSync } from 'node:child_process';
import { randomUUID, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import type { Express } from 'express';
import { Pool } from 'pg';
import request from 'supertest';
import { expect, it, vi } from 'vitest';
import { connections } from '../../scripts/database.ts';
import { createApp } from '../../src/app.js';
import { mockDelivery } from '../../src/clients/mock.js';
import { environmentSchemas } from '../../src/config/env.schema.js';
import { leaseDispatches, acknowledge } from '../../src/db/leases.js';
import { startPublisher } from '../../src/jobs/publisher.js';
import { startWorker } from '../../src/jobs/worker.js';
import { createLogger } from '../../src/logging/logger.js';
import { claimDispatch } from '../../src/repositories/dispatch.repository.js';
import { apiRoutes } from '../../src/routes/api.routes.js';
import { useTestDatabase } from './test-database.js';

const { createMock } = createRequire(import.meta.url)('../../../mock/dist/src/webhook.js') as {
  createMock: (pool: Pool, secret: string, mode: () => string) => Express;
};
const { setup, database, credentials, runtime } = useTestDatabase(8);
const origin = 'http://localhost:8080';
const logger = createLogger('test', 'silent');
const secret = randomBytes(32).toString('hex');
const settings = environmentSchemas.api.parse({
  DATABASE_URL: runtime,
  REDIS_URL: 'redis://localhost',
  APP_ORIGIN: origin,
  MOCK_ALIAS: 'test',
  JWT_SECRET: randomBytes(32).toString('hex'),
  JWT_ISSUER: 'test',
  JWT_AUDIENCE: 'browser',
});
const api = createApp(
  'api',
  async () => ({ postgres: true, redis: true }),
  logger,
  apiRoutes(database, settings),
);
const base = '/api/v1/decisions';
let manager: string;

async function login(email: string): Promise<string> {
  const response = await request(api)
    .post('/api/v1/auth/login')
    .set('Origin', origin)
    .send({ email, password: credentials.DEMO_PASSWORD })
    .expect(200);
  return response.body.access_token;
}

const post = (path: string, token = manager) =>
  request(api).post(path).auth(token, { type: 'bearer' });
const retry = (id: string, token = manager) =>
  post('/api/v1/actions/' + id + '/retry', token).send({});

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

async function approve(): Promise<{ decision_id: string; action_id: string; tracking_id: string }> {
  const id = await submit();
  const response = await post(base + '/' + id + '/approve')
    .send({})
    .expect(202);
  return response.body;
}

async function waitFor(id: string, status: string, attempts?: number) {
  return vi.waitFor(
    async () => {
      const { rows } = await setup.query(
        `
 SELECT status,cycle,tracking_id,receipt_id,
 (SELECT count(*)::int FROM attempts WHERE action_id=a.id) AS attempts,
 (SELECT count(*)::int FROM mock.mock_receipts WHERE action_id=a.id) AS receipts
 FROM actions a WHERE a.id=$1`,
        [id],
      );
      expect(rows[0]).toMatchObject({
        status,
        ...(attempts ? { attempts } : {}),
        receipts: status === 'HANDOFF_ACCEPTED' ? 1 : 0,
      });
      return rows[0];
    },
    { timeout: 25000, interval: 30 },
  );
}

function docker(...args: string[]) {
  return execFileSync('docker', args, { encoding: 'utf8', timeout: 30000 }).trim();
}

it('recovers webhook failures with one receipt and one winning manual retry', async () => {
  manager = await login('manager@alpha.test');
  const viewer = await login('viewer@alpha.test');
  const beta = await login('manager@beta.test');
  const name = 'vynqe-recovery-' + randomUUID();
  docker('run', '-d', '--name', name, '-p', '127.0.0.1::6379', 'redis:7-alpine');
  const pool = new Pool({ connectionString: connections(new URL(runtime).pathname.slice(1)).mock });
  let mode = 'accept';
  const mock = createMock(pool, secret, () => mode);
  const server = mock.listen(0, '127.0.0.1');
  server.keepAliveTimeout = 60000;
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing mock address');
    const options = {
      REDIS_URL: 'redis://' + docker('port', name, '6379/tcp'),
      WORKER_CONCURRENCY: 2,
      RETRY_ATTEMPTS: 5,
      WEBHOOK_TIMEOUT_MS: 2000,
      RETRY_DELAY_MS: 100,
      MOCK_ALIAS: 'test',
      MOCK_CREDENTIAL: secret,
      MOCK_URL: 'http://127.0.0.1:' + address.port + '/webhook',
      MOCK_DEDUPLICATES: true,
    };
    const deliver = mockDelivery(options);
    const worker = startWorker(database, options, logger, deliver);
    const start = () => startPublisher(database, options.REDIS_URL, logger);
    let publisher = start();
    try {
      await request(mock).post('/webhook').send({}).expect(401);
      await expect(pool.query('SELECT * FROM actions')).rejects.toThrow();
      const rejected = await submit();
      await post(base + '/' + rejected + '/reject')
        .send({ reason: 'POLICY' })
        .expect(200);
      expect((await setup.query('SELECT id FROM actions')).rowCount).toBe(0);

      const healthy = await approve();

      const accepted = await waitFor(healthy.action_id, 'HANDOFF_ACCEPTED', 1);
      const replay = await post(base + '/' + healthy.decision_id + '/approve')
        .send({})
        .expect(200);
      expect(replay.body).toMatchObject({
        action_id: healthy.action_id,
        receipt_id: accepted.receipt_id,
      });
      await retry(healthy.action_id).expect(409);

      mode = 'timeout_once';
      const lost = await approve();

      const recovered = await waitFor(lost.action_id, 'HANDOFF_ACCEPTED');
      expect(recovered.attempts).toBeGreaterThanOrEqual(2);
      expect(recovered.attempts).toBeLessThanOrEqual(options.RETRY_ATTEMPTS);
      const firstAttempt = await setup.query(
        'SELECT error_class FROM attempts WHERE action_id=$1 AND attempt_no=1',
        [lost.action_id],
      );
      expect(firstAttempt.rows[0].error_class).toBe('UNCONFIRMED');

      for (const scenario of ['temporary', 'rate_limit']) {
        mode = scenario;
        const transient = await approve();

        await waitFor(transient.action_id, 'RETRY_SCHEDULED');
        mode = 'accept';
        await waitFor(transient.action_id, 'HANDOFF_ACCEPTED');
      }

      mode = 'invalid_receipt';
      const unknown = await approve();

      await waitFor(unknown.action_id, 'UNKNOWN', 1);
      await retry(unknown.action_id).expect(409);

      mode = 'reject';
      const failed = await approve();

      await waitFor(failed.action_id, 'HANDOFF_FAILED', 1);
      await retry(failed.action_id, viewer).expect(403);
      await retry(failed.action_id, beta).expect(404);
      mode = 'accept';
      const results = await Promise.all([retry(failed.action_id), retry(failed.action_id)]);
      expect(results.map((r) => r.status).sort()).toEqual([202, 409]);

      expect(await waitFor(failed.action_id, 'HANDOFF_ACCEPTED', 2)).toMatchObject({
        cycle: 2,
        tracking_id: failed.tracking_id,
      });

      await verifyHistory(failed, viewer);

      server.close();
      server.closeAllConnections();
      await once(server, 'close');
      const offline = await approve();

      await waitFor(offline.action_id, 'HANDOFF_FAILED', 5);
      server.listen(address.port, '127.0.0.1');
      await once(server, 'listening');
      await retry(offline.action_id).expect(202);

      await waitFor(offline.action_id, 'HANDOFF_ACCEPTED', 6);

      // Simulate death after the remote commit but before saving the local result.
      await publisher.close();
      const interrupted = await approve();
      const [lease] = await leaseDispatches(database);
      if (!lease) throw new Error('Expected dispatch');
      await acknowledge(database, lease);
      const claim = await claimDispatch(database, lease, 5, 30000);
      if (!claim || claim === 'publishing') throw new Error('Expected claim');
      const result = await deliver(claim, AbortSignal.timeout(5000));
      if (result.status !== 'HANDOFF_ACCEPTED') throw new Error('Expected acceptance');
      const changed = {
        ...claim,
        payload: { ...(claim.payload as object), customer_ref: 'C1002' },
      };
      expect(await deliver(changed, AbortSignal.timeout(2000))).toMatchObject({ httpStatus: 409 });
      await setup.query("UPDATE actions SET lease_until=now()-interval '1 second' WHERE id=$1", [
        interrupted.action_id,
      ]);
      await setup.query('UPDATE outbox SET available_at=now() WHERE action_id=$1', [
        interrupted.action_id,
      ]);

      publisher = start();
      expect((await waitFor(interrupted.action_id, 'HANDOFF_ACCEPTED', 2)).receipt_id).toBe(
        result.receiptId,
      );
    } finally {
      await worker.close();
      await publisher.close();
    }
  } finally {
    server.close();
    server.closeAllConnections();
    await pool.end();
    docker('rm', '-fv', name);
  }
}, 150000);

async function verifyHistory(
  decision: { decision_id: string; tracking_id: string },
  viewer: string,
) {
  const read = (path: string) => request(api).get(path).auth(viewer, { type: 'bearer' });
  const history = await read(base + '/' + decision.decision_id + '/history').expect(200);
  expect(history.body.tracking_id).toBe(decision.tracking_id);
  const items = history.body.items;
  expect(items.map((row: { event: string }) => row.event)).toEqual([
    'DECISION_CREATED',
    'DECISION_APPROVED',
    'HANDOFF_ATTEMPT',
    'HANDOFF_FAILED',
    'MANUAL_RETRY',
    'HANDOFF_ATTEMPT',
    'HANDOFF_ACCEPTED',
  ]);
  expect(items[2]).toMatchObject({ cycle: 1, attempt: 1, http_status: 400 });
  expect(items[5]).toMatchObject({ cycle: 2, attempt: 1, http_status: 202 });
  expect(history.text).not.toMatch(/metadata|request_id|payload|outcome|signature|secret/i);
  const list = await read(base)
    .query({ review_status: 'APPROVED', q: decision.tracking_id })
    .expect(200);
  expect(list.body.items).toHaveLength(1);
  expect(list.body.items[0]).toMatchObject({
    decision_id: decision.decision_id,
    attempt_count: 2,
    last_http_status: 202,
  });
}
