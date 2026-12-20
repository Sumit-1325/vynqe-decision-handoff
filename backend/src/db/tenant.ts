import { z } from 'zod';

import type { Prisma, PrismaClient } from '../generated/prisma/client.js';

declare const scoped: unique symbol;

// Tenant repositories accept only the transaction initialized below.
export type TenantClient = Prisma.TransactionClient & { readonly [scoped]: true };

export async function withTenant<T>(
  database: PrismaClient,
  organizationId: string,
  operation: (transaction: TenantClient) => Promise<T>,
): Promise<T> {
  const tenantId = z.uuid().parse(organizationId);

  return database.$transaction(async (transaction) => {
    // The third argument limits the tenant setting to this transaction.
    await transaction.$queryRaw`SELECT set_config('app.organization_id', ${tenantId}, true)`;

    return operation(transaction as TenantClient);
  });
}
