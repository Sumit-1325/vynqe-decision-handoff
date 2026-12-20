import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { retryAction } from '@/api/actions.api';
import type { User } from '@/api/auth.api';
import type { Decision } from '@/api/decisions.api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { workspaceKey } from './queries';

type Props = { user: User; actionId: string; row: Decision };

export function RetryAction({ user, actionId, row }: Props) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const retry = useMutation({
    mutationFn: () => retryAction(actionId),
    retry: false,
    onSettled: async () => {
      setOpen(false);
      await client.invalidateQueries({ queryKey: workspaceKey(user) });
    },
  });
  const busy = retry.isPending;
  if (retry.isError || retry.isSuccess)
    return <p role="alert">Refresh to verify the latest handoff status before trying again.</p>;
  return (
    <Dialog
      title="Retry failed handoff"
      description={
        'Send ' +
        row.recommended_action +
        ' for ' +
        row.customer_ref +
        ' again using the same tracking ID.'
      }
      open={open}
      onOpenChange={setOpen}
      busy={busy}
      trigger={<Button disabled={busy}>Retry handoff</Button>}
    >
      <div className="flex flex-wrap justify-end gap-3">
        <DialogClose asChild>
          <Button disabled={busy} variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button disabled={busy} onClick={() => retry.mutate()}>
          {busy ? 'Scheduling…' : 'Confirm retry'}
        </Button>
      </div>
    </Dialog>
  );
}
