import { z } from 'zod';
import { pagination } from './decision.schema.js';

export const eventTypes = [
  'DECISION_CREATED',
  'DECISION_APPROVED',
  'DECISION_REJECTED',
  'MANUAL_RETRY',
  'HANDOFF_ACCEPTED',
  'HANDOFF_FAILED',
  'RETRY_SCHEDULED',
  'UNKNOWN',
  'ORGANIZATION_CREATED',
  'INVITATION_CREATED',
  'INVITATION_RESENT',
  'INVITATION_REVOKED',
  'INVITATION_ACCEPTED',
  'USER_CREATED',
  'USER_UPDATED',
  'WEBHOOK_UPDATED',
] as const;

export const auditFilters = pagination.extend({
  event: z.enum(eventTypes).optional(),
});
export type AuditFilters = z.infer<typeof auditFilters>;
