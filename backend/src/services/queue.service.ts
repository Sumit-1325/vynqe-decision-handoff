import type { Redis } from 'ioredis';
import { heartbeatKey, heartbeatState } from '../jobs/heartbeat.js';
import type { createQueue } from '../jobs/queue.js';

export const unavailable = () => ({
  available: false,
  counts: null,
  worker: null,
  publisher: null,
  observed_at: new Date().toISOString(),
});

export function queueService(redis: Redis, queue: ReturnType<typeof createQueue>) {
  return async () => {
    if (redis.status !== 'ready') return unavailable();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        deadline = setTimeout(() => reject(new Error('Queue read timed out')), 2000);
      });
      const [counts, [worker, publisher]] = await Promise.race([
        Promise.all([
          queue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'paused'),
          redis.mget(heartbeatKey('worker'), heartbeatKey('publisher')),
        ]),
        timeout,
      ]);

      return {
        available: true,
        observed_at: new Date().toISOString(),
        counts: {
          waiting: counts.waiting,
          active: counts.active,
          delayed: counts.delayed,
          failed: counts.failed,
          paused: counts.paused,
        },
        worker: heartbeatState(worker ?? null),
        publisher: heartbeatState(publisher ?? null),
      };
    } catch {
      return unavailable();
    } finally {
      clearTimeout(deadline);
    }
  };
}

export type QueueReader = ReturnType<typeof queueService>;
