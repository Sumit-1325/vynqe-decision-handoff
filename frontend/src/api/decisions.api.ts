import { z } from 'zod';
import type { rejectionReasons } from '@/constants/statuses';
import { readApi } from './client';
import { postOnce } from './session';

export const reviews = ['PENDING_APPROVAL', 'APPROVED', 'REJECTED'] as const;
export const handoffs = [
  'PENDING_DISPATCH',
  'QUEUED',
  'PROCESSING',
  'RETRY_SCHEDULED',
  'HANDOFF_ACCEPTED',
  'HANDOFF_FAILED',
  'UNKNOWN',
] as const;

const decision = z
  .object({
    decision_id: z.uuid(),
    customer_ref: z.string(),
    decision: z.string(),
    reason_codes: z.array(z.string()),
    recommended_action: z.string(),
    created_at: z.iso.datetime({ offset: true }),
    status: z.enum(reviews),
    reviewer_name: z.string().nullable(),
    reviewed_at: z.iso.datetime({ offset: true }).nullable(),
    rejection_reason: z.string().nullable(),
    comment: z.string().nullable(),
    attempt_count: z.int().nonnegative().optional(),
    last_http_status: z.int().nullish(),
    last_error: z.string().nullish(),
    action_id: z.uuid().nullish(),
    cycle: z.int().positive().nullish(),
    receipt_id: z.string().nullish(),
    next_run_at: z.iso.datetime({ offset: true }).nullish(),
    tracking_id: z.uuid().nullable(),
    handoff_status: z.enum(handoffs).nullable(),
  })
  .transform((row) => ({ ...row, id: row.decision_id }));

export type Decision = z.infer<typeof decision>;
export type Review =
  | { action: 'approve' }
  | { action: 'reject'; reason: keyof typeof rejectionReasons; comment: string };
const page = z.object({ items: z.array(decision), next_cursor: z.uuid().nullable() });

export function listDecisions(search: string, signal: AbortSignal) {
  return readApi(`/decisions?${search}`, page, signal);
}

export function getDecision(id: string, signal: AbortSignal) {
  return readApi(`/decisions/${z.uuid().parse(id)}`, decision, signal);
}

export async function submitReview(id: string, input: Review) {
  const { action, ...body } = input;
  const response = await postOnce(`/decisions/${z.uuid().parse(id)}/${action}`, body);
  return decision.parse(await response.json());
}
