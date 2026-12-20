import { z } from 'zod';

export function integerBetween(min: number, max: number) {
  return z.coerce.number().int().min(min).max(max);
}

export const secret = z.string().trim().min(32);
export const destinationAlias = z.string().regex(/^[a-z0-9_-]+$/);

export const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ }).refine((value) => {
  const url = URL.parse(value);

  if (!url?.hostname || !url.username || !url.password) {
    return false;
  }

  return url.pathname.length > 1;
});

export const redisUrl = z
  .url({ protocol: /^rediss?$/ })
  .refine((value) => Boolean(URL.parse(value)?.hostname));

export const httpUrl = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = URL.parse(value);

  return Boolean(url?.hostname && !url.username && !url.password && !url.hash);
});

export const localOrigin = 'http://localhost:8080';
export const viteOrigin = 'http://localhost:5173';

export const origin = httpUrl.refine((value) => {
  const url = URL.parse(value);
  return value === localOrigin || (url?.protocol === 'https:' && url.origin === value);
});
