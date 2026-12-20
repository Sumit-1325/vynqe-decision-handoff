import type { PrismaClient } from '../generated/prisma/client.js';
import { withTenant } from '../db/tenant.js';
import type { Signup, Invitation } from '../schemas/onboarding.schema.js';
import type { AuditContext } from './audit.repository.js';

type Result = { result: string };
type Pending = {
  id: string;
  email: string;
  membership_role: Invitation['membership_role'];
  expires_at: Date;
};

export function onboardingRepository(db: PrismaClient) {
  async function register(request: string, input: Signup, digest: string, alias: string) {
    const [row] = await db.$queryRaw<Result[]>`
      SELECT public.register_workspace(${request}::uuid, ${input.organization_name},
        ${input.name}, ${input.email}, ${digest}, ${alias}) AS result
    `;
    return row!.result;
  }

  function list(org: string) {
    return withTenant(
      db,
      org,
      (tx) => tx.$queryRaw<Pending[]>`
      SELECT id, email, role::text AS membership_role, expires_at
      FROM invitations WHERE organization_id = ${org}::uuid
        AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
      ORDER BY expires_at, id
    `,
    );
  }

  function invite(
    { organizationId, actor, requestId }: AuditContext,
    input: Invitation,
    digest: string,
  ) {
    return withTenant(db, organizationId, async (tx) => {
      const [row] = await tx.$queryRaw<Result[]>`
        SELECT public.issue_invitation(${actor}::uuid,${requestId}::uuid,
          ${input.email},${input.membership_role}::public."Role",${digest}) AS result
      `;
      return row!.result;
    });
  }

  function change(
    { organizationId, actor, requestId }: AuditContext,
    id: string,
    digest: string | null,
  ) {
    return withTenant(db, organizationId, async (tx) => {
      const [row] = await tx.$queryRaw<Result[]>`
        SELECT public.change_invitation(${actor}::uuid,${requestId}::uuid,
          ${id}::uuid,${digest}) AS result
      `;
      return row!.result;
    });
  }

  async function accept(request: string, tokenHash: string, name: string, passwordHash: string) {
    const [row] = await db.$queryRaw<Result[]>`
      SELECT public.accept_invitation(${request}::uuid,${tokenHash},${name},${passwordHash}) AS result
    `;
    return row!.result;
  }

  return { register, list, invite, change, accept };
}
