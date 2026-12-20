import { withTenant } from '../db/tenant.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { retryFailed } from '../repositories/action.repository.js';
import type { AuditContext } from '../repositories/audit.repository.js';

export function actionService(database: PrismaClient) {
  return async (context: AuditContext, id: string) => {
    const { organizationId } = context;
    return withTenant(database, organizationId, async (tx) => {
      const result = await retryFailed(tx, organizationId, id);
      if (!result) {
        const existing = await tx.action.findFirst({
          where: { id, organizationId },
          select: { status: true },
        });
        return existing
          ? { kind: 'conflict' as const, status: existing.status }
          : { kind: 'missing' as const };
      }
      await tx.auditEvent.create({
        data: {
          ...context,
          resourceId: id,
          event: 'MANUAL_RETRY',
          metadata: { cycle: result.cycle, decision_id: result.decisionId },
        },
      });
      return {
        kind: 'saved' as const,
        body: {
          action_id: id,
          tracking_id: result.trackingId,
          cycle: result.cycle,
          handoff_status: 'PENDING_DISPATCH',
        },
      };
    });
  };
}
