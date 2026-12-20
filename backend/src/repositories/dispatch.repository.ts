import { randomUUID } from 'node:crypto';

import { withTenant } from '../db/tenant.js';
import type { PrismaClient, Prisma } from '../generated/prisma/client.js';
import type { Dispatch } from '../jobs/queue.js';

export type Claim = Dispatch & {
  token: string;
  attemptNo: number;
  payload: Prisma.JsonValue;
  destinationVersion: number;
  alias: string;
  secretRef: string;
  uncertain: boolean;
};

export type Outcome =
  | { status: 'HANDOFF_ACCEPTED'; receiptId: string; httpStatus: number }
  | { status: 'HANDOFF_FAILED' | 'UNKNOWN'; errorClass: string; httpStatus?: number }
  | { status: 'RETRY_SCHEDULED'; errorClass: string; nextRunAt: Date; httpStatus?: number };

export function claimDispatch(
  database: PrismaClient,
  job: Dispatch,
  budget: number,
  leaseMs: number,
  deduplicates = true,
) {
  const { organizationId, actionId, cycle } = job;
  return withTenant(database, organizationId, async (tx): Promise<Claim | 'publishing' | null> => {
    // Serialize contenders on the action, never across an external call.
    const [row] = await tx.$queryRaw<
      {
        payload: Prisma.JsonValue;
        version: number;
        alias: string;
        secretRef: string;
        published: boolean;
      }[]
    >`
      SELECT a.payload, a.destination_version AS version, o.published_at IS NOT NULL AS published,
             w.alias, w.secret_ref AS "secretRef"
      FROM actions a
      JOIN outbox o ON (o.organization_id,o.action_id,o.cycle)=(a.organization_id,a.id,a.cycle)
      JOIN webhook_configs w ON w.organization_id=a.organization_id AND w.version=a.destination_version
      JOIN organizations org ON org.id=a.organization_id
      WHERE a.organization_id=${organizationId}::uuid AND a.id=${actionId}::uuid
        AND a.cycle=${cycle} AND org.status='ACTIVE'
        AND (a.next_run_at IS NULL OR a.next_run_at<=now())
        AND (a.status IN ('PENDING_DISPATCH','QUEUED','RETRY_SCHEDULED')
             OR (a.status='PROCESSING' AND a.lease_until<=now()))
      FOR UPDATE OF a
    `;
    if (!row) return null;
    if (!row.published) return 'publishing';

    const prior = await tx.attempt.findFirst({
      where: { organizationId, actionId, cycle },
      orderBy: { attemptNo: 'desc' },
      select: { attemptNo: true, finishedAt: true },
    });
    if (prior && !prior.finishedAt) {
      await tx.$executeRaw`
      UPDATE attempts SET finished_at=clock_timestamp(), error_class='LEASE_EXPIRED'
      WHERE organization_id=${organizationId}::uuid AND action_id=${actionId}::uuid
      AND cycle=${cycle} AND attempt_no=${prior.attemptNo}
    `;
    }

    const attemptNo = (prior?.attemptNo ?? 0) + 1;
    const uncertain =
      !!prior &&
      !!(await tx.attempt.findFirst({
        where: {
          organizationId,
          actionId,
          cycle,
          errorClass: { in: ['LEASE_EXPIRED', 'UNCONFIRMED'] },
        },
        select: { attemptNo: true },
      }));

    if (attemptNo > budget || (uncertain && !deduplicates)) {
      // A crashed final attempt may already have reached the receiver.
      const status = uncertain ? 'UNKNOWN' : 'HANDOFF_FAILED';
      await tx.action.update({
        where: { id: actionId },
        data: {
          status,
          claimToken: null,
          leaseUntil: null,
          nextRunAt: null,
        },
      });
      await tx.auditEvent.create({
        data: {
          organizationId,
          resourceId: actionId,
          requestId: randomUUID(),
          actor: 'WORKER',
          event: status,
          metadata: { cycle, attempt: attemptNo - 1 },
        },
      });
      return null;
    }

    const token = randomUUID();
    await tx.$executeRaw`
      UPDATE actions SET status='PROCESSING',claim_token=${token}::uuid,
      lease_until=clock_timestamp()+${leaseMs}::int*interval '1 millisecond',next_run_at=NULL
      WHERE id=${actionId}::uuid AND organization_id=${organizationId}::uuid AND cycle=${cycle}
    `;
    await tx.attempt.create({ data: { organizationId, actionId, cycle, attemptNo } });
    return {
      ...job,
      token,
      attemptNo,
      payload: row.payload,
      destinationVersion: row.version,
      alias: row.alias,
      secretRef: row.secretRef,
      uncertain,
    };
  });
}

export function finishDispatch(database: PrismaClient, claim: Claim, result: Outcome) {
  const { organizationId, actionId, cycle, token, attemptNo } = claim;
  const next = result.status === 'RETRY_SCHEDULED' ? result.nextRunAt : null;
  const receipt = result.status === 'HANDOFF_ACCEPTED' ? result.receiptId : null;

  return withTenant(database, organizationId, async (tx) => {
    const [saved] = await tx.$queryRaw<{ finishedAt: Date }[]>`
      UPDATE actions SET status=${result.status}::"HandoffStatus",receipt_id=${receipt},
        next_run_at=${next},claim_token=NULL,lease_until=NULL
      WHERE organization_id=${organizationId}::uuid AND id=${actionId}::uuid
        AND cycle=${cycle} AND claim_token=${token}::uuid
        AND status='PROCESSING' AND lease_until>clock_timestamp()
      RETURNING clock_timestamp() AS "finishedAt"
    `;
    if (!saved) return false;

    await tx.attempt.update({
      where: {
        organizationId_actionId_cycle_attemptNo: { organizationId, actionId, cycle, attemptNo },
      },
      data: {
        finishedAt: saved.finishedAt,
        httpStatus: result.httpStatus ?? null,
        errorClass: 'errorClass' in result ? result.errorClass : null,
        outcome: receipt
          ? { status: result.status, receipt_id: receipt }
          : { status: result.status },
        nextRetryAt: next,
      },
    });
    await tx.auditEvent.create({
      data: {
        organizationId,
        resourceId: actionId,
        requestId: token,
        actor: 'WORKER',
        event: result.status,
        metadata: { cycle, attempt: attemptNo },
      },
    });
    if (next) {
      await tx.outbox.update({
        where: { organizationId_actionId_cycle: { organizationId, actionId, cycle } },
        data: { availableAt: next, leaseUntil: null },
      });
    }
    return true;
  });
}
