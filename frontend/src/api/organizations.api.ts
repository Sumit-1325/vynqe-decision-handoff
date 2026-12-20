import { z } from 'zod';
import type { Account } from './users.api';
import { readApi } from './client';
import { writeOnce, postOnce } from './session';

const organization = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  created_at: z.iso.datetime({ offset: true }),
});
const directory = z.object({ items: z.array(organization) });
export type Organization = z.infer<typeof organization>;

export function listOrganizations(signal: AbortSignal) {
  return readApi('/organizations', directory, signal);
}
export function provision(input: { name: string; slug: string; admin: Account }) {
  return postOnce('/organizations', input);
}
export function setOrganizationStatus(id: string, status: Organization['status']) {
  return writeOnce(`/organizations/${z.uuid().parse(id)}`, { status }, 'PATCH');
}
