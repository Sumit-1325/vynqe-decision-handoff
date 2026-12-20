import { Prisma } from '../generated/prisma/client.js';
import type { AuditFilters } from '../schemas/audit.schema.js';
import type { TenantClient } from '../db/tenant.js';

export type AuditContext = { organizationId: string; actor: string; requestId: string };
type Event = 'DECISION_CREATED' | 'DECISION_APPROVED' | 'DECISION_REJECTED';

export function recordDecisionEvent(
  tx: TenantClient,
  context: AuditContext,
  resourceId: string,
  event: Event,
  metadata: Record<string, string> = {},
) {
  return tx.auditEvent.create({ data: { ...context, resourceId, event, metadata } });
}

type AuditRow = {
  id: string;
  event: string;
  actor: string;
  occurred_at: Date;
  decision_id: string | null;
  tracking_id: string | null;
};

// Resolve user identities in the same tenant. Never return metadata or raw actor values.
const projection = Prisma.sql`
    SELECT e.id,e.event,e.occurred_at,
           CASE e.actor WHEN 'WORKER' THEN 'Worker' WHEN 'INGESTION' THEN 'Ingestion'
                ELSE coalesce(u.name,'Former user') END AS actor,
           coalesce(d.id,a.decision_id) AS decision_id,a.tracking_id
    FROM audit_events e
    LEFT JOIN users u ON u.organization_id=e.organization_id AND u.id::text=e.actor
    LEFT JOIN decisions d ON d.organization_id=e.organization_id AND d.id=e.resource_id
    LEFT JOIN actions a ON a.organization_id=e.organization_id
           AND (a.id=e.resource_id OR a.decision_id=d.id)
`;

export function decisionEvents(tx: TenantClient, org: string, id: string, actionId?: string) {
  return tx.$queryRaw<AuditRow[]>`
    ${projection}
    WHERE e.organization_id=${org}::uuid AND e.resource_id IN (${id}::uuid,${actionId ?? null}::uuid)
    ORDER BY e.occurred_at,e.id
  `;
}

export async function auditPage(
  tx: TenantClient,
  organizationId: string,
  { cursor, event, limit }: AuditFilters,
) {
  const anchor = cursor
    ? await tx.auditEvent.findFirst({
        where: { organizationId, id: cursor, ...(event ? { event } : {}) },
        select: { occurredAt: true },
      })
    : null;
  if (cursor && !anchor) return null;

  const rows = await tx.$queryRaw<AuditRow[]>`
    ${projection}
    WHERE e.organization_id=${organizationId}::uuid
    ${event ? Prisma.sql`AND e.event=${event}` : Prisma.empty}
    ${anchor ? Prisma.sql`AND (e.occurred_at,e.id)<(${anchor.occurredAt},${cursor}::uuid)` : Prisma.empty}
    ORDER BY e.occurred_at DESC,e.id DESC
    LIMIT ${limit + 1}
  `;

  const items = rows.slice(0, limit);
  return { items, next_cursor: rows.length > limit ? items.at(-1)!.id : null };
}
