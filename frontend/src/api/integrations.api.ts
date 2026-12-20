import { z } from 'zod';
import { readApi } from './client';
import { writeOnce } from './session';

const destination = z.object({
  alias: z.string().nullable(),
  version: z.int().nonnegative(),
  created_at: z.iso.datetime({ offset: true }).nullable(),
  allowed_aliases: z.array(z.string()),
});

export function getDestination(signal: AbortSignal) {
  return readApi('/webhook', destination, signal);
}
export function publishDestination(alias: string, version: number) {
  return writeOnce('/webhook', { alias, version }, 'PUT');
}
