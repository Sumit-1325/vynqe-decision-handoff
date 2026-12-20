import type { DashboardFilters } from '../schemas/decision.schema.js';
import { withTenant } from '../db/tenant.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { SessionUser } from '../schemas/auth.schema.js';
import { platformCounts, tenantCounts } from '../repositories/dashboard.repository.js';

export function dashboardService(database: PrismaClient) {
  return async (user: SessionUser, filters: DashboardFilters) => {
    const org = user.organization_id;
    if (!org) return platformCounts(database, user.id);
    return withTenant(database, org, (tx) => tenantCounts(tx, org, filters));
  };
}
