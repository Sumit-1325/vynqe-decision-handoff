import { useRef, useState, type ReactNode, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, type User } from '@/api/auth.api';
import { verifySession } from '@/api/session';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { workspaceKey } from '../decisions/queries';

type Props = {
  user: User;
  trigger: string;
  variant?: 'default' | 'outline';
  title: string;
  description: string;
  confirm: string;
  conflict: string;
  children?: ReactNode;
  save: (form: FormData) => Promise<Response | void> | undefined;
};

function explain(error: unknown, conflict: string) {
  if (error instanceof ApiError) {
    if (error.status === 409) return conflict;
    if (error.status === 422) return 'Check the supplied fields and try again.';
    if (error.status === 403 || error.status === 401) return 'Access changed. Sign in again.';
    if (error.status === 404) return 'This record is no longer available.';
  }
  return 'Unable to confirm the change. Check the latest saved state before trying again.';
}

export function AdminDialog({
  user,
  trigger,
  variant = 'default',
  title,
  description,
  confirm,
  conflict,
  children,
  save,
}: Props) {
  const client = useQueryClient();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      // Passwords stay in the form and never enter the query cache.
      await save(new FormData(event.currentTarget));
      setOpen(false);
    } catch (failure) {
      setError(explain(failure, conflict));
    } finally {
      await verifySession();
      await client.invalidateQueries({ queryKey: workspaceKey(user) });
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={title}
      description={description}
      busy={busy}
      open={open}
      onOpenChange={(value) => {
        setError('');
        setOpen(value);
      }}
      trigger={
        <Button disabled={busy} variant={variant}>
          {trigger}
        </Button>
      }
    >
      <form className="space-y-4" onSubmit={submit}>
        <fieldset disabled={busy} className="grid min-w-0 gap-3">
          {children}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap justify-end gap-3">
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={busy}>
              Cancel
            </Button>
          </DialogClose>
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : confirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
