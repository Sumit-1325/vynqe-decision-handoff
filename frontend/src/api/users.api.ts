import { z } from 'zod';
import { readApi } from './client';
import { writeOnce, postOnce } from './session';

export const membershipRoles = ['VIEWER', 'MANAGER', 'ORG_ADMIN'] as const;
const member = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.email(),
  role: z.enum(membershipRoles),
  active: z.boolean(),
});
const directory = z.object({ items: z.array(member) });
export type Member = z.infer<typeof member>;
export type Account = { name: string; email: string; password: string };
type Access = { membership_role: Member['role']; active: boolean };

export function listMembers(signal: AbortSignal) {
  return readApi('/users', directory, signal);
}
export function addMember(input: Account & Pick<Access, 'membership_role'>) {
  return postOnce('/users', input);
}
export function editMember(id: string, input: Partial<Access>) {
  return writeOnce(`/users/${z.uuid().parse(id)}`, input, 'PATCH');
}
