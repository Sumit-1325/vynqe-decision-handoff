import type { Logger } from 'pino';
import type { PrismaClient } from '../generated/prisma/client.js';
import { acknowledge, leaseDispatches, type Lease } from '../db/leases.js';
import { createQueue, jobId, type Dispatch } from './queue.js';

type Queue = ReturnType<typeof createQueue>;

async function publish(database: PrismaClient, queue: Queue, lease: Lease) {
  const { organizationId, actionId, cycle } = lease;
  const data: Dispatch = { organizationId, actionId, cycle };
  // BullMQ deduplicates existing jobs by ID. Re-adding missing jobs also
  // handles a Redis restart or a publisher crash before the database commit.
  await queue.add('dispatch', data, { jobId: jobId(data) });
  await acknowledge(database, lease);
}

export async function publishBatch(database: PrismaClient, queue: Queue) {
  const leases = await leaseDispatches(database);
  const results = await Promise.allSettled(leases.map((lease) => publish(database, queue, lease)));
  if (results.some((result) => result.status === 'rejected')) {
    throw new Error('Unconfirmed publication. Leases will expire.');
  }
  return leases.length;
}

export function startPublisher(database: PrismaClient, url: string, logger: Logger) {
  const queue = createQueue(url, logger);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let running: Promise<void>;
  let healthy = false;

  async function tick() {
    let delay = 1000;
    try {
      if ((await queue.client).status !== 'ready') throw new Error('Redis unavailable');
      if (stopped) return;
      const count = await publishBatch(database, queue);
      if (!healthy) logger.info('Outbox publisher ready');
      healthy = true;
      if (count === 20) delay = 50;
    } catch {
      if (healthy) logger.warn('Outbox polling interrupted');
      healthy = false;
      delay = 2000;
    }
    if (!stopped)
      timer = setTimeout(() => {
        running = tick();
      }, delay);
  }

  running = tick();
  return {
    ready: () => healthy,
    dispatch: 'running' as const,
    async close() {
      stopped = true;
      clearTimeout(timer);
      // Closing Redis also unblocks a publisher waiting for its first connection.
      await Promise.all([queue.close(), running]);
    },
  };
}
