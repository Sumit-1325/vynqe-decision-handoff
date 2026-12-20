import { z } from 'zod';
import { readApi } from './client';

const count = z.int().nonnegative();
const tenant = z.object({
  scope: z.literal('tenant'),
  pending: count,
  approved: count,
  rejected: count,
  failed: count,
  daily: z
    .array(z.object({ date: z.iso.date(), count }))
    .min(1)
    .max(31),
});
const platform = z.object({
  scope: z.literal('platform'),
  organizations: count,
  active: count,
  suspended: count,
});

export type TenantTotals = z.infer<typeof tenant>;
export function dashboard(signal: AbortSignal, search: string) {
  return readApi(
    search ? `/dashboard?${search}` : '/dashboard',
    z.discriminatedUnion('scope', [tenant, platform]),
    signal,
  );
}
