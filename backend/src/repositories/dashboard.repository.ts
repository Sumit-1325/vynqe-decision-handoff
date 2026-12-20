import { Prisma } from '../generated/prisma/client.js';
import type { DashboardFilters } from '../schemas/decision.schema.js';
import { z } from 'zod';
import type { TenantClient } from '../db/tenant.js';
import type { PrismaClient } from '../generated/prisma/client.js';

type Platform = { organizations: number; active: number; suspended: number };
type Totals = {
  pending: number;
  approved: number;
  rejected: number;
  failed: number;
  daily: { date: string; count: number }[];
};

export async function platformCounts(database: PrismaClient, actor: string) {
  const [row] = await database.$queryRaw<
    Platform[]
  >`SELECT * FROM public.platform_counts(${actor}::uuid)`;
  return row ? { scope: 'platform', ...row } : null;
}

function searchClause(q?: string) {
  if (!q) return Prisma.empty;
  const pattern = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
  const byId = z.uuid().safeParse(q).success
    ? Prisma.sql`OR d.id=${q}::uuid OR a.tracking_id=${q}::uuid`
    : Prisma.empty;
  return Prisma.sql`AND (d.customer_ref ILIKE ${pattern} OR d.decision ILIKE ${pattern}
   OR d.recommended_action ILIKE ${pattern} ${byId})`;
}

export async function tenantCounts(tx: TenantClient, org: string, filters: DashboardFilters) {
  const { from, to, action, q, review_status, handoff_status } = filters;

  // The unique organization/decision constraint keeps a failed handoff within its approval.
  const [row] = await tx.$queryRaw<Totals[]>`
    WITH period AS (
      SELECT COALESCE(${from ?? null}::date, (now() AT TIME ZONE 'UTC')::date - 6) AS first_day,
             COALESCE(${to ?? null}::date, (now() AT TIME ZONE 'UTC')::date) AS last_day
    ), selected AS (
      SELECT (d.created_at AT TIME ZONE 'UTC')::date AS day, d.review_status, a.status
      FROM decisions d
      LEFT JOIN actions a ON a.organization_id=d.organization_id AND a.decision_id=d.id
      WHERE d.organization_id=${org}::uuid
      ${
        from && to
          ? Prisma.sql`AND d.created_at >= (${from}::date::timestamp AT TIME ZONE 'UTC')
        AND d.created_at < ((${to}::date + 1)::timestamp AT TIME ZONE 'UTC')`
          : Prisma.empty
      }
      ${action ? Prisma.sql`AND d.recommended_action=${action}` : Prisma.empty}
      ${review_status ? Prisma.sql`AND d.review_status=${review_status}::"ReviewStatus"` : Prisma.empty}
      ${handoff_status ? Prisma.sql`AND a.status=${handoff_status}::"HandoffStatus"` : Prisma.empty}
      ${searchClause(q)}
    ), days AS (
      SELECT first_day + n AS day FROM period, generate_series(0,last_day-first_day) n
    ), volume AS (
      SELECT days.day, count(selected.day)::int AS count
      FROM days LEFT JOIN selected USING (day)
      GROUP BY days.day
    )
    SELECT (count(*) FILTER (WHERE review_status='PENDING_APPROVAL'))::int AS pending,
           (count(*) FILTER (WHERE review_status='APPROVED'))::int AS approved,
           (count(*) FILTER (WHERE review_status='REJECTED'))::int AS rejected,
           (count(*) FILTER (WHERE status='HANDOFF_FAILED'))::int AS failed,
           (SELECT json_agg(json_build_object('date',day,'count',count) ORDER BY day) FROM volume) AS daily
    FROM selected
  `;
  return { scope: 'tenant', ...row };
}
