import { z } from 'zod';
import { loginSchema, request } from './auth.api';
import { readApi } from './client';
import { postOnce, writeOnce } from './session';

export const invitationSchema = z.strictObject({
  email: loginSchema.shape.email,
  membership_role: z.enum(['VIEWER', 'MANAGER']),
});
const pending = invitationSchema.extend({
  id: z.uuid(),
  expires_at: z.iso.datetime({ offset: true }),
});
const issued = z.object({ id: z.uuid(), invitation_url: z.url() });
export type Invite = z.infer<typeof invitationSchema>;

export function listInvitations(signal: AbortSignal) {
  return readApi('/invitations', z.object({ items: z.array(pending) }), signal);
}

export async function issueInvitation(target: Invite | string) {
  const response =
    typeof target === 'string'
      ? await postOnce(`/invitations/${z.uuid().parse(target)}/resend`, {})
      : await postOnce('/invitations', target);
  return issued.parse(await response.json()).invitation_url;
}

export function revokeInvitation(id: string) {
  return writeOnce(`/invitations/${z.uuid().parse(id)}`, {}, 'DELETE');
}

export function acceptInvitation(input: {
  token: string;
  name: string;
  password: string;
  confirm_password: string;
}) {
  return request('/invitations/accept', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}
