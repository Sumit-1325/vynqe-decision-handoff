import type { TenantClient } from '../db/tenant.js';
import type { Destination } from '../schemas/administration.schema.js';
import type { AuditContext } from './audit.repository.js';

export function latestDestination(tx: TenantClient, organizationId: string) {
  return tx.webhookConfig.findFirst({
    where: { organizationId },
    orderBy: { version: 'desc' },
    select: { alias: true, version: true, createdAt: true },
  });
}

export async function publishDestination(
  tx: TenantClient,
  { actor, requestId }: AuditContext,
  input: Destination,
) {
  const [row] = await tx.$queryRaw<{ result: string }[]>`
    SELECT public.publish_destination(
      ${actor}::uuid, ${requestId}::uuid, ${input.alias}, ${input.version}::integer
    ) AS result
  `;
  return row!.result;
}
