import type { TenantClient } from '../db/tenant.js';
import { Prisma } from '../generated/prisma/client.js';

export function readAttempts(tx: TenantClient, organizationId: string, actionId: string) {
  return tx.attempt.findMany({
    where: { organizationId, actionId },
    orderBy: [{ cycle: 'asc' }, { attemptNo: 'asc' }],
    select: {
      cycle: true,
      attemptNo: true,
      startedAt: true,
      finishedAt: true,
      httpStatus: true,
      errorClass: true,
      nextRetryAt: true,
    },
  });
}

type Summary = {
  action_id: string;
  attempt_count: number;
  last_http_status: number | null;
  last_error: string | null;
};

// Keep the list bounded to one summary per action, regardless of retry count.
export async function attemptSummaries(tx: TenantClient, organizationId: string, ids: string[]) {
  if (!ids.length) return new Map<string, Summary>();
  const actionIds = Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`));

  const rows = await tx.$queryRaw<Summary[]>`
    SELECT DISTINCT ON (action_id) action_id,
           (count(*) OVER (PARTITION BY action_id))::int AS attempt_count,
           http_status AS last_http_status, error_class AS last_error
    FROM attempts
    WHERE organization_id=${organizationId}::uuid AND action_id IN (${actionIds})
    ORDER BY action_id,cycle DESC,attempt_no DESC
  `;

  return new Map(rows.map((row) => [row.action_id, row]));
}
