import { Queue } from 'bullmq';
import type { Logger } from 'pino';
import { z } from 'zod';

export const queueName = 'handoffs';
export const dispatchSchema = z.strictObject({
  organizationId: z.uuid(),
  actionId: z.uuid(),
  cycle: z.int().positive(),
});

export type Dispatch = z.infer<typeof dispatchSchema>;

export function jobId(job: Dispatch) {
  return job.actionId + '-' + job.cycle;
}

export function createQueue(url: string, logger: Logger) {
  const queue = new Queue<Dispatch>(queueName, {
    connection: { url, connectTimeout: 2000, commandTimeout: 3000, maxRetriesPerRequest: 1 },
    defaultJobOptions: { removeOnComplete: true, removeOnFail: true },
  });

  queue.on('error', () => logger.debug('Queue connection unavailable'));
  return queue;
}
