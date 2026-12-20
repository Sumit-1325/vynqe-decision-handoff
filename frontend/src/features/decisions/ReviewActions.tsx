import { Check, X } from 'lucide-react';
import { actionLabel } from './format';
import { useState } from 'react';
import type { User } from '@/api/auth.api';
import type { Decision, Review } from '@/api/decisions.api';
import { rejectionReasons } from '@/constants/statuses';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { Select } from '@/components/ui/fields';

type Props = { user: User; row: Decision; busy: boolean; submit: (review: Review) => void };

function RejectForm({ busy, submit }: Pick<Props, 'busy' | 'submit'>) {
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!reason) return setError('Select a rejection reason.');
        if (reason === 'OTHER' && !comment.trim())
          return setError('A comment is required for Other.');
        submit({
          action: 'reject',
          reason: reason as keyof typeof rejectionReasons,
          comment: comment.trim(),
        });
      }}
    >
      <label className="grid gap-1 font-semibold">
        Rejection reason *
        <Select
          disabled={busy}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setError('');
          }}
        >
          <option value="">Select a reason</option>
          {Object.entries(rejectionReasons).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </Select>
      </label>
      <label className="grid gap-1 font-semibold">
        Comment {reason === 'OTHER' ? '*' : '(optional)'}
        <textarea
          disabled={busy}
          rows={3}
          value={comment}
          onChange={(e) => {
            setComment(e.target.value);
            setError('');
          }}
          className="w-full rounded-lg border bg-card p-3 font-normal"
        />
      </label>
      {error && (
        <p role="alert" className="text-[var(--danger)]">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        <DialogClose asChild>
          <Button disabled={busy} type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button disabled={busy} className="bg-[#b42336]">
          {busy ? 'Saving…' : 'Confirm rejection'}
        </Button>
      </div>
    </form>
  );
}

export function ReviewActions({ user, row, busy, submit }: Props) {
  const [open, setOpen] = useState<Review['action'] | null>(null);
  const summary = 'Customer ' + row.customer_ref + ' · ' + actionLabel(row.recommended_action);
  const reasons = <p className="mb-4">Source reasons · {row.reason_codes.join(', ')}</p>;

  return (
    <div className="mt-6 flex flex-wrap justify-end gap-3">
      {user.permissions.includes('decision:reject') && (
        <Dialog
          title="Reject decision"
          description={summary + '. Rejection is final and stops this handoff.'}
          busy={busy}
          open={open === 'reject'}
          onOpenChange={(value) => setOpen(value ? 'reject' : null)}
          trigger={
            <Button variant="outline" disabled={busy}>
              <X /> Reject
            </Button>
          }
        >
          {reasons}
          <RejectForm busy={busy} submit={submit} />
        </Dialog>
      )}
      {user.permissions.includes('decision:approve') && (
        <Dialog
          title="Approve decision"
          description={
            summary + '. Approval is final and schedules this action for the external workflow.'
          }
          busy={busy}
          open={open === 'approve'}
          onOpenChange={(value) => setOpen(value ? 'approve' : null)}
          trigger={
            <Button disabled={busy}>
              <Check /> Approve
            </Button>
          }
        >
          {reasons}
          <div className="flex flex-wrap justify-end gap-3">
            <DialogClose asChild>
              <Button disabled={busy} variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button disabled={busy} onClick={() => submit({ action: 'approve' })}>
              {busy ? 'Saving…' : 'Confirm approval'}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
