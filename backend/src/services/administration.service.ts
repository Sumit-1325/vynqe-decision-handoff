import { hash } from 'argon2';
import { withTenant } from '../db/tenant.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { AuditContext } from '../repositories/audit.repository.js';
import { members, addMember, editMembership } from '../repositories/membership.repository.js';
import { organizationRepository, type Actor } from '../repositories/organization.repository.js';
import { latestDestination, publishDestination } from '../repositories/webhook.repository.js';
import type {
  NewOrganization,
  NewMember,
  MembershipChange,
  Destination,
} from '../schemas/administration.schema.js';

export function administrationService(db: PrismaClient, alias: string) {
  const organizations = organizationRepository(db);

  async function provision(actor: Actor, input: NewOrganization) {
    const digest = await hash(input.admin.password);
    return organizations.provision(actor, input, digest, alias);
  }

  function users(org: string) {
    return withTenant(db, org, (tx) => members(tx, org));
  }

  async function createUser(context: AuditContext, input: NewMember) {
    // Keep password hashing outside the transaction and organization lock.
    const digest = await hash(input.password);
    return withTenant(db, context.organizationId, (tx) => addMember(tx, context, input, digest));
  }

  function updateUser(context: AuditContext, id: string, input: MembershipChange) {
    return withTenant(db, context.organizationId, (tx) => editMembership(tx, context, id, input));
  }

  async function webhook(org: string) {
    const current = await withTenant(db, org, (tx) => latestDestination(tx, org));
    return {
      alias: current?.alias ?? null,
      version: current?.version ?? 0,
      created_at: current?.createdAt ?? null,
      allowed_aliases: [alias],
    };
  }

  function publish(context: AuditContext, input: Destination) {
    if (input.alias !== alias) return 'invalid_alias';
    return withTenant(db, context.organizationId, (tx) => publishDestination(tx, context, input));
  }

  return {
    organizations: organizations.list,
    provision,
    setStatus: organizations.setStatus,
    users,
    createUser,
    updateUser,
    webhook,
    publish,
  };
}
