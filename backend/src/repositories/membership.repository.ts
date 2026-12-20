import type { TenantClient } from '../db/tenant.js';
import type { NewMember, MembershipChange } from '../schemas/administration.schema.js';
import type { AuditContext } from './audit.repository.js';

export function members(tx: TenantClient, organizationId: string) {
  return tx.user.findMany({
    where: { organizationId },
    select: { id: true, name: true, email: true, role: true, active: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
}

export async function addMember(
  tx: TenantClient,
  { actor, requestId }: AuditContext,
  input: NewMember,
  digest: string,
) {
  const [row] = await tx.$queryRaw<{ result: string }[]>`
    SELECT public.add_member(
      ${actor}::uuid, ${requestId}::uuid, ${input.name}, ${input.email},
      ${digest}, ${input.membership_role}::public."Role"
    ) AS result
  `;
  return row!.result;
}

export async function editMembership(
  tx: TenantClient,
  { actor, requestId }: AuditContext,
  id: string,
  input: MembershipChange,
) {
  const [row] = await tx.$queryRaw<{ result: string }[]>`
    SELECT public.edit_member(
      ${actor}::uuid, ${requestId}::uuid, ${id}::uuid,
      ${input.membership_role ?? null}::public."Role", ${input.active ?? null}::boolean
    ) AS result
  `;
  return row!.result;
}
