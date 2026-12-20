import { z } from 'zod';
import { HandoffStatus, RejectionReason, ReviewStatus } from '../generated/prisma/enums.js';

const validText = (value: string) => !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value);
const text = z.string().trim().min(1).refine(validText, 'Invalid text');

export const recommendation = z.strictObject({
  customer_ref: text,
  decision: text,
  reason_codes: z.array(text).min(1),
  recommended_action: text,
  approval_required: z.literal(true).default(true),
});

export const decisionId = z.strictObject({ id: z.uuid() });
export const approval = z.strictObject({});
export const rejection = z
  .strictObject({
    reason: z.enum(RejectionReason),
    comment: z.string().trim().refine(validText, 'Invalid text').optional(),
  })
  .refine((input) => input.reason !== 'OTHER' || !!input.comment, {
    path: ['comment'],
    message: 'Provide a comment for Other',
  });

export const pagination = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.int().max(100))
    .default(20),
});

const day = z.iso.date().refine((value) => !value.startsWith('0000'));
const selection = z.strictObject({
  q: text.optional(),
  action: text.optional(),
  from: day.optional(),
  to: day.optional(),
  review_status: z.enum(ReviewStatus).optional(),
  handoff_status: z.enum(HandoffStatus).optional(),
});

export const dayMs = 86400000;
function validPeriod({ from, to }: z.infer<typeof selection>) {
  if (!from && !to) return true;
  if (!from || !to) return false;
  const span = Date.parse(to) - Date.parse(from);
  return span >= 0 && span < 31 * dayMs;
}
const periodError = {
  message: 'Supply both UTC dates in order, up to 31 days inclusive',
  path: ['to'],
};
export const dashboardFilters = selection.refine(validPeriod, periodError);
export const filters = selection.extend(pagination.shape).refine(validPeriod, periodError);
export type DashboardFilters = z.infer<typeof dashboardFilters>;

export type Recommendation = z.infer<typeof recommendation>;
export type Filters = z.infer<typeof filters>;
export type Review = { status: 'APPROVED' } | ({ status: 'REJECTED' } & z.infer<typeof rejection>);
