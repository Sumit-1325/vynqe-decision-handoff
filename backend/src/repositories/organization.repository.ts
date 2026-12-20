import type { PrismaClient } from '../generated/prisma/client.js';
import type { NewOrganization } from '../schemas/administration.schema.js';

export type Actor = { actor: string; requestId: string };
type Organization = {
  id: string;
  name: string;
  slug: string;
  status: 'ACTIVE' | 'SUSPENDED';
  created_at: Date;
};

export function organizationRepository(db: PrismaClient) {
  function list(actor: string) {
    return db.$queryRaw<Organization[]>`
      SELECT * FROM public.platform_organizations(${actor}::uuid)
    `;
  }

  async function provision(
    { actor, requestId }: Actor,
    input: NewOrganization,
    digest: string,
    alias: string,
  ) {
    const { name, slug, admin } = input;
    const [row] = await db.$queryRaw<{ result: string }[]>`
      SELECT public.provision_organization(
        ${actor}::uuid, ${requestId}::uuid, ${name}, ${slug},
        ${admin.name}, ${admin.email}, ${digest}, ${alias}
      ) AS result
    `;
    return row!.result;
  }

  async function setStatus(
    { actor, requestId }: Actor,
    id: string,
    status: Organization['status'],
  ) {
    const [row] = await db.$queryRaw<{ result: string }[]>`
      SELECT public.set_organization_status(
        ${actor}::uuid, ${requestId}::uuid, ${id}::uuid, ${status}::public."OrganizationStatus"
      ) AS result
    `;
    return row!.result;
  }

  return { list, provision, setStatus };
}
