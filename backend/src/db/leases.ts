import type { PrismaClient } from '../generated/prisma/client.js';
import type { Dispatch } from '../jobs/queue.js';
import { withTenant } from './tenant.js';

export type Lease = Dispatch & { leaseUntil: Date };

export function leaseDispatches(database: PrismaClient) {
  return database.$queryRaw<Lease[]>`
     SELECT organization_id AS "organizationId", action_id AS "actionId",
            cycle, lease_until AS "leaseUntil"
     FROM public.lease_dispatches()`;
}

export function acknowledge(database: PrismaClient, lease: Lease) {
  const { organizationId, actionId, cycle, leaseUntil } = lease;
  return withTenant(database, organizationId, async (tx) => {
    // The original deadline fences late queue acknowledgements. Keep the first
    // publication time and move the next reconciliation check into the future.
    const changed = await tx.$executeRaw`
      UPDATE outbox SET published_at=coalesce(published_at,now()),
        available_at=now()+interval '30 seconds', lease_until=NULL
      WHERE organization_id=${organizationId}::uuid AND action_id=${actionId}::uuid
      AND cycle=${cycle} AND lease_until=${leaseUntil} AND lease_until>clock_timestamp()`;
    if (!changed) return false;

    await tx.action.updateMany({
      where: { organizationId, id: actionId, cycle, status: 'PENDING_DISPATCH' },
      data: { status: 'QUEUED' },
    });
    return true;
  });
}
