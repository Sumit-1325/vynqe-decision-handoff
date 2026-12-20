import { z } from 'zod';

import { Role } from '../generated/prisma/enums.js';

export const loginBody = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(1024),
});

export const accessClaims = z.object({
  sub: z.uuid(),
  sid: z.uuid(),
  org: z.uuid().nullable(),
  role: z.enum(Role),
});

export type Login = z.infer<typeof loginBody>;
export type AccessClaims = z.infer<typeof accessClaims>;

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: AccessClaims['role'];
  organization_id: string | null;
  organization_name: string | null;
}
