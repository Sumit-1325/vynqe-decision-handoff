import { withTenant } from '../db/tenant.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { auditPage, decisionEvents } from '../repositories/audit.repository.js';
import { readAttempts } from '../repositories/history.repository.js';
import type { AuditFilters } from '../schemas/audit.schema.js';

export function auditService(database: PrismaClient) {
  function list(organizationId: string, filters: AuditFilters) {
    return withTenant(database, organizationId, (tx) => auditPage(tx, organizationId, filters));
  }

  function history(organizationId: string, id: string) {
    return withTenant(database, organizationId, async (tx) => {
      const decision = await tx.decision.findFirst({
        where: { id, organizationId },
        select: { action: { select: { id: true, trackingId: true } } },
      });
      if (!decision) return null;

      const action = decision.action;
      const events = await decisionEvents(tx, organizationId, id, action?.id);
      const attempts = action ? await readAttempts(tx, organizationId, action.id) : [];
      const items = [
        ...events,
        ...attempts.map((row) => ({
          id: `attempt-${row.cycle}-${row.attemptNo}`,
          event: 'HANDOFF_ATTEMPT',
          actor: 'Worker',
          occurred_at: row.startedAt,
          cycle: row.cycle,
          attempt: row.attemptNo,
          finished_at: row.finishedAt,
          http_status: row.httpStatus,
          error_class: row.errorClass,
          next_retry_at: row.nextRetryAt,
        })),
      ];

      items.sort(
        (a, b) => a.occurred_at.getTime() - b.occurred_at.getTime() || a.id.localeCompare(b.id),
      );
      return { decision_id: id, tracking_id: action?.trackingId ?? null, items };
    });
  }

  return { list, history };
}
