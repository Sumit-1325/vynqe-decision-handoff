import { createHash } from 'node:crypto';

import { z } from 'zod';

import type { PrismaClient } from '../generated/prisma/client.js';

export const ingestionKey = z
  .string()
  .min(32)
  .max(512)
  .regex(/^[!-~]+$/);

export function hashIngestionKey(key: string) {
  return createHash('sha256').update(key).digest('hex');
}

export async function authenticateIngestionKey(
  database: PrismaClient,
  key: string | undefined,
): Promise<string | null> {
  const parsed = ingestionKey.safeParse(key);

  if (!parsed.success) {
    return null;
  }

  const digest = hashIngestionKey(parsed.data);
  const [result] = await database.$queryRaw<{ id: string | null }[]>`
    SELECT public.ingestion_organization(${digest}) AS id
  `;

  return result?.id ?? null;
}
