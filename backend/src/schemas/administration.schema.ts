import { z } from 'zod';
import { destinationAlias } from '../config/validators.js';
import { loginBody } from './auth.schema.js';

const name = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((value) => !value.includes('\0'));
export const account = z.strictObject({
  name,
  email: loginBody.shape.email,
  password: z
    .string()
    .min(8)
    .max(1024)
    .refine((value) => value.trim().length >= 8),
});

const membership = z.enum(['VIEWER', 'MANAGER', 'ORG_ADMIN']);
export const createMember = account.extend({ membership_role: membership });
export const editMember = z
  .strictObject({
    membership_role: membership.optional(),
    active: z.boolean().optional(),
  })
  .refine((input) => input.membership_role !== undefined || input.active !== undefined);

export const createOrganization = z.strictObject({
  name,
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .max(63)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  admin: account,
});
export const editOrganization = z.strictObject({ status: z.enum(['ACTIVE', 'SUSPENDED']) });
export const updateWebhook = z.strictObject({
  alias: destinationAlias,
  version: z.int().nonnegative().max(2147483646),
});
export const resourceId = z.uuid();

export type NewOrganization = z.infer<typeof createOrganization>;
export type NewMember = z.infer<typeof createMember>;
export type MembershipChange = z.infer<typeof editMember>;
export type Destination = z.infer<typeof updateWebhook>;
