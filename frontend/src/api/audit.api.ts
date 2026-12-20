import { z } from 'zod';
import { readApi } from './client';

const time = z.iso.datetime({ offset: true });
const entry = z.object({
  id: z.string(),
  actor: z.string(),
  event: z.string(),
  occurred_at: time,
  decision_id: z.uuid().nullish(),
  tracking_id: z.uuid().nullish(),
  cycle: z.int().optional(),
  attempt: z.int().optional(),
  finished_at: time.nullish(),
  http_status: z.int().nullish(),
  error_class: z.string().nullish(),
  next_retry_at: time.nullish(),
});
const page = z.object({ items: z.array(entry), next_cursor: z.uuid().nullable() });
const history = z.object({
  items: z.array(entry),
  decision_id: z.uuid(),
  tracking_id: z.uuid().nullable(),
});
export type Entry = z.infer<typeof entry>;

export function getHistory(id: string, signal: AbortSignal) {
  return readApi(`/decisions/${z.uuid().parse(id)}/history`, history, signal);
}
export function getAudit(search: string, signal: AbortSignal) {
  return readApi(`/audit?${search}`, page, signal);
}
