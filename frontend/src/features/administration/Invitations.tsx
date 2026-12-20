import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ApiError, roleNames, type User } from '@/api/auth.api';
import {
  invitationSchema,
  issueInvitation,
  listInvitations,
  revokeInvitation,
  type Invite,
} from '@/api/invitations.api';
import { QueryState } from '@/components/shared/Content';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/fields';
import { Button } from '@/components/ui/button';
import { Alert, toast } from '@/components/ui/feedback';
import { workspaceKey } from '../decisions/queries';
import { AdminDialog } from './AdminDialog';

function InviteDialog({ onIssued }: { onIssued: (url: string) => void }) {
  const [open, setOpen] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Invite>({
    resolver: zodResolver(invitationSchema),
    defaultValues: { membership_role: 'VIEWER' },
  });
  async function invite(values: Invite) {
    try {
      const url = await issueInvitation(values);
      setOpen(false);
      onIssued(url);
    } catch (error) {
      const message =
        error instanceof ApiError && error.status === 409
          ? 'That email already has an account or pending invitation.'
          : error instanceof ApiError && error.status === 503
            ? 'Invitation delivery is unavailable.'
            : 'Could not create the invitation. Refresh the list and try again.';
      setError('root', { message });
    }
  }
  return (
    <Dialog
      title="Invite user"
      trigger={<Button>Invite user</Button>}
      open={open}
      description="Invite a manager or viewer to this organization. Links expire in 24 hours."
      busy={isSubmitting}
      onOpenChange={(value) => {
        reset();
        setOpen(value);
      }}
    >
      <form className="grid gap-4" noValidate onSubmit={handleSubmit(invite)}>
        <label className="grid gap-1">
          Email address
          <Input type="email" {...register('email')} />
        </label>
        {errors.email && <Alert>{errors.email.message}</Alert>}
        <label className="grid gap-1">
          Role
          <Select {...register('membership_role')}>
            <option value="VIEWER">Viewer</option>
            <option value="MANAGER">Manager</option>
          </Select>
        </label>
        {errors.root && <Alert>{errors.root.message}</Alert>}
        <div className="flex flex-wrap justify-end gap-3">
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={isSubmitting}>
              Cancel
            </Button>
          </DialogClose>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Creating…' : 'Create invitation'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function Invitations({ user }: { user: User }) {
  const client = useQueryClient();
  const [link, setLink] = useState('');
  const key = [...workspaceKey(user), 'invitations'];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => listInvitations(signal),
    staleTime: 0,
    refetchInterval: 60000,
  });
  function issued(url: string) {
    setLink(url);
    toast.success('Invitation link ready');
    void client.invalidateQueries({ queryKey: workspaceKey(user) });
  }

  return (
    <section className="surface space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>Pending invitations</h2>
        <InviteDialog onIssued={issued} />
      </div>
      {link && (
        <div className="grid gap-2 rounded-lg bg-accent p-3">
          <label className="grid gap-1 font-semibold">
            Local invitation link
            <Input readOnly value={link} onFocus={(e) => e.target.select()} />
          </label>
          <p>Share privately with the invited person. No email was sent.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  toast.success('Link copied');
                } catch {
                  toast.error('Select the link and copy it manually.');
                }
              }}
            >
              Copy link
            </Button>
            <Button variant="outline" onClick={() => setLink('')}>
              Dismiss
            </Button>
          </div>
        </div>
      )}
      <QueryState data={query.data} failed={query.isError} retry={query.refetch}>
        {(page) =>
          page.items.length === 0 ? (
            <p>No pending invitations.</p>
          ) : (
            <ul className="divide-y">
              {page.items.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <strong>{row.email}</strong>
                    <small className="block">
                      {roleNames[row.membership_role]} · Expires{' '}
                      {new Date(row.expires_at).toLocaleString()}
                    </small>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <AdminDialog
                      user={user}
                      trigger="Resend"
                      variant="outline"
                      title="Resend invitation"
                      description={
                        'Replace the link for ' +
                        row.email +
                        '? The previous link will stop working.'
                      }
                      confirm="Replace link"
                      conflict="Refresh invitations and try again."
                      save={async () => {
                        issued(await issueInvitation(row.id));
                      }}
                    />
                    <AdminDialog
                      user={user}
                      trigger="Revoke"
                      variant="outline"
                      title="Revoke invitation"
                      description={'Disable the invitation for ' + row.email + '?'}
                      confirm="Revoke invitation"
                      conflict="Refresh invitations and try again."
                      save={async () => {
                        await revokeInvitation(row.id);
                        setLink('');
                        toast.success('Invitation revoked');
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </QueryState>
    </section>
  );
}
