import { Redis } from 'ioredis';
import { queueService } from '../../src/services/queue.service.js';
import { startHeartbeat, heartbeatKey } from '../../src/jobs/heartbeat.js';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { beforeAll, expect, it, vi } from 'vitest';

import { leaseDispatches, acknowledge } from '../../src/db/leases.js';
import { publishBatch, startPublisher } from '../../src/jobs/publisher.js';
import { createQueue, jobId, type Dispatch } from '../../src/jobs/queue.js';
import { startWorker, type DeliveryAdapter } from '../../src/jobs/worker.js';
import { createLogger } from '../../src/logging/logger.js';
import { claimDispatch, finishDispatch } from '../../src/repositories/dispatch.repository.js';
import { decisionService } from '../../src/services/decision.service.js';
import { useTestDatabase } from './test-database.js';

const { setup, database } = useTestDatabase(6);
const decisions = decisionService(database);
const logger = createLogger('test', 'silent');
let alpha: string, beta: string, manager: string;

beforeAll(async () => {
  const { rows } = await setup.query(
    "SELECT organization_id,id FROM users WHERE role='MANAGER' ORDER BY email",
  );
  alpha = rows[0].organization_id;
  beta = rows[1].organization_id;
  manager = rows[0].id;
});

async function approve(): Promise<Dispatch> {
  const context = { organizationId: alpha, actor: 'INGESTION', requestId: randomUUID() };
  const record = await decisions.create(context, {
    customer_ref: 'C1001',
    decision: 'nudge',
    reason_codes: ['TEST'],
    recommended_action: 'SEND',
    approval_required: true,
  });
  const result = await decisions.review(
    { ...context, actor: manager, requestId: randomUUID() },
    record.decision_id,
    { status: 'APPROVED' },
  );
  if (result.kind !== 'saved' || !result.body.action_id) throw new Error('Expected approval');
  return { organizationId: alpha, actionId: result.body.action_id, cycle: 1 };
}

async function state(job: Dispatch) {
  const { rows } = await setup.query(
    `
 SELECT a.status,o.published_at,a.receipt_id,
 (SELECT count(*)::int FROM attempts WHERE action_id=a.id) AS attempts
 FROM actions a JOIN outbox o ON a.id=o.action_id AND a.cycle=o.cycle WHERE a.id=$1`,
    [job.actionId],
  );
  return rows[0];
}

async function lease(job: Dispatch) {
  const found = (await leaseDispatches(database)).find((row) => row.actionId === job.actionId);
  if (!found) throw new Error('Expected due outbox entry');
  return found;
}

async function expire(job: Dispatch) {
  await setup.query("UPDATE actions SET lease_until=now()-interval '1 second' WHERE id=$1", [
    job.actionId,
  ]);
}

const accepted = {
  status: 'HANDOFF_ACCEPTED',
  receiptId: 'test-receipt',
  httpStatus: 202,
} as const;

it('blocks replay after a lost worker claim without receiver deduplication', async () => {
  const job = await approve();
  await acknowledge(database, await lease(job));
  expect(await claimDispatch(database, job, 5, 30000, false)).toBeTruthy();
  await expire(job);
  expect(await claimDispatch(database, job, 5, 30000, false)).toBeNull();
  expect(await state(job)).toMatchObject({ status: 'UNKNOWN', attempts: 1 });
});

it('leases exclusively, reclaims a crashed publisher and fences a late acknowledgement', async () => {
  const job = await approve();
  const batch = (await Promise.all([leaseDispatches(database), leaseDispatches(database)])).flat();
  expect(batch).toHaveLength(1);
  expect(await claimDispatch(database, job, 5, 30000)).toBe('publishing');
  await setup.query("UPDATE outbox SET lease_until=now()-interval '1 second' WHERE action_id=$1", [
    job.actionId,
  ]);
  const current = await lease(job);
  expect(await acknowledge(database, batch[0]!)).toBe(false);
  expect(await acknowledge(database, current)).toBe(true);
  expect(await state(job)).toMatchObject({ status: 'QUEUED', attempts: 0 });
  const claim = await claimDispatch(database, job, 5, 30000);
  if (!claim || claim === 'publishing') throw new Error('Expected a claim');
  await finishDispatch(database, claim, accepted);
});

it('skips suspended tenants, mismatched identities, stale cycles and competing claims', async () => {
  const job = await approve();
  await setup.query("UPDATE organizations SET status='SUSPENDED' WHERE id=$1", [alpha]);
  try {
    expect(await leaseDispatches(database)).toEqual([]);
    expect(await claimDispatch(database, job, 5, 30000)).toBeNull();
  } finally {
    await setup.query("UPDATE organizations SET status='ACTIVE' WHERE id=$1", [alpha]);
  }
  await acknowledge(database, await lease(job));
  for (const mismatch of [{ organizationId: beta }, { actionId: randomUUID() }, { cycle: 2 }]) {
    expect(await claimDispatch(database, { ...job, ...mismatch }, 5, 30000)).toBeNull();
  }
  const claims = await Promise.all([
    claimDispatch(database, job, 5, 30000),
    claimDispatch(database, job, 5, 30000),
  ]);
  expect(claims.filter(Boolean)).toHaveLength(1);
  const first = claims.find(Boolean);
  if (!first || first === 'publishing') throw new Error('Expected a worker claim');
  await expire(job);
  const replacement = await claimDispatch(database, job, 5, 30000);
  if (!replacement || replacement === 'publishing') throw new Error('Expected recovery');
  expect(replacement.attemptNo).toBe(2);
  expect(await finishDispatch(database, first, accepted)).toBe(false);
  expect(await finishDispatch(database, replacement, accepted)).toBe(true);
  expect(await claimDispatch(database, job, 5, 30000)).toBeNull();
  expect(await state(job)).toMatchObject({ status: 'HANDOFF_ACCEPTED', attempts: 2 });
});

it('preserves the durable retry time and budget even when the last worker disappears', async () => {
  const job = await approve();
  await acknowledge(database, await lease(job));
  const claim = await claimDispatch(database, job, 2, 30000);
  if (!claim || claim === 'publishing') throw new Error('Expected a claim');
  await finishDispatch(database, claim, {
    status: 'RETRY_SCHEDULED',
    errorClass: 'TEMPORARY',
    nextRunAt: new Date(Date.now() + 60000),
  });
  expect(await claimDispatch(database, job, 2, 30000)).toBeNull();
  await setup.query('UPDATE actions SET next_run_at=now() WHERE id=$1', [job.actionId]);
  expect(await claimDispatch(database, job, 2, 30000)).toMatchObject({ attemptNo: 2 });
  await expire(job);
  expect(await claimDispatch(database, job, 2, 30000)).toBeNull();
  expect(await state(job)).toMatchObject({ status: 'UNKNOWN', attempts: 2 });
});

function docker(...args: string[]) {
  return execFileSync('docker', args, { encoding: 'utf8', timeout: 30000 }).trim();
}

it('recovers from a Redis outage, duplicate publication, publisher restart and job loss', async () => {
  const name = 'vynqe-test-' + randomUUID();
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = socket.address();
  if (!address || typeof address === 'string') throw new Error('No test port');
  await new Promise<void>((resolve) => socket.close(() => resolve()));
  const endpoint = '127.0.0.1:' + address.port;
  const url = 'redis://' + endpoint;
  docker('run', '-d', '--name', name, '-p', endpoint + ':6379', 'redis:7-alpine');
  const clients: { close: () => Promise<unknown> }[] = [];
  try {
    const redis = new Redis(url, { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
    redis.on('error', () => {});
    clients.push({ close: async () => redis.disconnect() });
    const monitor = createQueue(url, logger);
    clients.push(monitor);
    const read = queueService(redis, monitor);
    await vi.waitFor(
      async () =>
        expect(await read()).toMatchObject({
          available: true,
          counts: { waiting: 0 },
          worker: { state: 'missing' },
        }),
      { timeout: 10000 },
    );
    const stop = startHeartbeat(redis, 'worker', () => true);
    try {
      await vi.waitFor(async () =>
        expect(await read()).toMatchObject({ worker: { state: 'running' } }),
      );
      expect(await redis.ttl(heartbeatKey('worker'))).toBeGreaterThan(0);
    } finally {
      stop();
    }
    docker('stop', '-t', '2', name);
    expect(await read()).toMatchObject({ available: false, counts: null, worker: null });
    const offline = startPublisher(database, url, logger);
    clients.push(offline);
    const job = await approve();
    expect(await state(job)).toMatchObject({ status: 'PENDING_DISPATCH', published_at: null });
    docker('start', name);
    await vi.waitFor(async () => expect((await state(job)).status).toBe('QUEUED'), {
      timeout: 15000,
    });
    await offline.close();
    clients.pop();
    const queue = createQueue(url, logger);
    clients.push(queue);
    await queue.waitUntilReady();
    const id = jobId(job);

    // Simulate death between Redis acknowledgement and the SQL update.
    await setup.query('UPDATE outbox SET published_at=NULL,available_at=now() WHERE action_id=$1', [
      job.actionId,
    ]);
    await lease(job);
    await queue.add('dispatch', job, { jobId: id });
    await setup.query('UPDATE outbox SET lease_until=now() WHERE action_id=$1', [job.actionId]);
    await publishBatch(database, queue);
    expect((await queue.getJob(id))?.data).toEqual(job);
    expect(await state(job)).toMatchObject({ status: 'QUEUED', published_at: expect.any(Date) });
    expect(await queue.getWaitingCount()).toBe(1);
    await vi.waitFor(
      async () => expect(await read()).toMatchObject({ available: true, counts: { waiting: 1 } }),
      { timeout: 10000 },
    );
    expect(JSON.stringify(await read())).not.toContain(job.actionId);

    await queue.remove(id);
    await setup.query('UPDATE outbox SET available_at=now() WHERE action_id=$1', [job.actionId]);
    const publisher = startPublisher(database, url, logger);
    clients.push(publisher);
    await vi.waitFor(async () => expect(await queue.getJob(id)).toBeTruthy(), { timeout: 10000 });
    const delivered: string[] = [];
    const adapter: DeliveryAdapter = async (claim) => {
      expect(await state(job)).toMatchObject({ status: 'PROCESSING', attempts: 1 });
      delivered.push(claim.actionId);
      return accepted;
    };
    const options = {
      REDIS_URL: url,
      WORKER_CONCURRENCY: 2,
      RETRY_ATTEMPTS: 5,
      WEBHOOK_TIMEOUT_MS: 1000,
    };
    clients.push(
      startWorker(database, options, logger, adapter),
      startWorker(database, options, logger, adapter),
    );
    await vi.waitFor(async () => expect((await state(job)).status).toBe('HANDOFF_ACCEPTED'), {
      timeout: 10000,
    });
    expect(delivered).toEqual([job.actionId]);
    expect(await state(job)).toMatchObject({ receipt_id: 'test-receipt', attempts: 1 });
  } finally {
    try {
      await Promise.all(clients.map((client) => client.close()));
    } finally {
      docker('rm', '-fv', name);
    }
  }
}, 90000);
