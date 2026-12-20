import type { z } from 'zod';
import { authorized } from './session';

export async function readApi<T>(path: `/${string}`, schema: z.ZodType<T>, signal: AbortSignal) {
  const response = await authorized(path, signal);
  const data = schema.parse(await response.json());
  signal.throwIfAborted();
  return data;
}
