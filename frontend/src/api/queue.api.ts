import { z } from 'zod';
import { readApi } from './client';

const count = z.int().nonnegative();
const time = z.iso.datetime({ offset: true });
const processState = z.object({
  state: z.enum(['running', 'interrupted', 'stale', 'missing']),
  last_seen: time.nullable(),
});
const metrics = z.discriminatedUnion('available', [
  z.object({ available: z.literal(false), observed_at: time }),
  z.object({
    available: z.literal(true),
    observed_at: time,
    worker: processState,
    publisher: processState,
    counts: z.object({
      waiting: count,
      active: count,
      delayed: count,
      failed: count,
      paused: count,
    }),
  }),
]);

export type ProcessState = z.infer<typeof processState>;
export function getQueue(signal: AbortSignal) {
  return readApi('/queue', metrics, signal);
}
