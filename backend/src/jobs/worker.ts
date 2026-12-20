import { DelayedError, Worker } from 'bullmq';
import type { Logger } from 'pino';
import type { PrismaClient } from '../generated/prisma/client.js';
import {
  claimDispatch,
  finishDispatch,
  type Claim,
  type Outcome,
} from '../repositories/dispatch.repository.js';
import { queueName, dispatchSchema, jobId } from './queue.js';

export type DeliveryAdapter = (claim: Claim, signal: AbortSignal) => Promise<Outcome>;
type Options = {
  REDIS_URL: string;
  WORKER_CONCURRENCY: number;
  RETRY_ATTEMPTS: number;
  WEBHOOK_TIMEOUT_MS: number;
  MOCK_DEDUPLICATES?: boolean;
};

export function startWorker(
  database: PrismaClient,
  options: Options,
  logger: Logger,
  deliver: DeliveryAdapter,
) {
  const timeout = options.WEBHOOK_TIMEOUT_MS;
  const budget = options.RETRY_ATTEMPTS;

  const worker = new Worker(
    queueName,
    async (job, token) => {
      const parsed = dispatchSchema.safeParse(job.data);
      if (!parsed.success || job.name !== 'dispatch' || job.id !== jobId(parsed.data)) return;

      const claim = await claimDispatch(
        database,
        parsed.data,
        budget,
        timeout + 15000,
        options.MOCK_DEDUPLICATES,
      );
      if (!claim) return;
      if (claim === 'publishing') {
        // Redis can assign a job before the publisher commits its acknowledgement.
        await job.moveToDelayed(Date.now() + 1000, token);
        throw new DelayedError();
      }

      let result: Outcome;
      try {
        result = await deliver(claim, AbortSignal.timeout(timeout));
      } catch {
        result = { status: 'UNKNOWN', errorClass: 'UNCONFIRMED' };
      }
      if (result.status === 'RETRY_SCHEDULED' && claim.attemptNo >= budget) {
        const { errorClass, httpStatus } = result;
        result = {
          status: errorClass === 'UNCONFIRMED' ? 'UNKNOWN' : 'HANDOFF_FAILED',
          errorClass,
          ...(httpStatus ? { httpStatus } : {}),
        };
      }
      if (claim.uncertain && result.status === 'HANDOFF_FAILED')
        result = { ...result, status: 'UNKNOWN' };
      const saved = await finishDispatch(database, claim, result);
      if (saved && result.status === 'RETRY_SCHEDULED') {
        await job.moveToDelayed(result.nextRunAt.getTime(), token);
        throw new DelayedError();
      }
    },
    {
      connection: { url: options.REDIS_URL, maxRetriesPerRequest: null },
      concurrency: options.WORKER_CONCURRENCY,
      autorun: false,
    },
  );

  worker.on('error', () => logger.debug('Worker connection interrupted'));
  worker.on('failed', () => logger.warn('Dispatch job interrupted'));
  void worker.run().catch(() => logger.error('Worker stopped unexpectedly'));

  return {
    ready: () => worker.isRunning(),
    dispatch: 'running' as const,
    async close() {
      await worker.close();
    },
  };
}
