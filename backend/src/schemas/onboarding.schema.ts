import { z } from 'zod';
import { account } from './administration.schema.js';

const registration = account.omit({ email: true }).extend({
  confirm_password: z.string().max(1024),
});
const matches = (input: z.infer<typeof registration>) => input.password === input.confirm_password;
const mismatch = { path: ['confirm_password'], message: 'Passwords must match' };

export const signupBody = registration
  .extend({
    email: account.shape.email,
    organization_name: account.shape.name,
  })
  .refine(matches, mismatch);

export const acceptanceBody = registration
  .extend({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  })
  .refine(matches, mismatch);

export const invitationBody = z.strictObject({
  email: account.shape.email,
  membership_role: z.enum(['MANAGER', 'VIEWER']),
});

export type Signup = z.infer<typeof signupBody>;
export type Acceptance = z.infer<typeof acceptanceBody>;
export type Invitation = z.infer<typeof invitationBody>;
