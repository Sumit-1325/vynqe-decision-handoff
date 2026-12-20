import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { z } from 'zod';
import { ApiError, type User } from '@/api/auth.api';
import { submitReview, type Decision, type Review } from '@/api/decisions.api';
import { snapshot } from '@/api/session';
import { routes } from '@/constants/routes';
import { rejectionReasons } from '@/constants/statuses';
import { QueryState } from '@/components/shared/Content';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/feedback';
import { detailKey, useDecision, workspaceKey } from './queries';
import { received } from './format';
import { ReviewActions } from './ReviewActions';
import { ActivityTimeline } from '../audit/ActivityTimeline';
import { RetryAction } from './RetryAction';

function Activity({ row, user }: { row: Decision; user: User }) {
  return (
    <section className="surface space-y-6 p-5">
      <h2>Activity timeline</h2>
      <ActivityTimeline user={user} row={row} />
      {row.handoff_status && (
        <div className="space-y-3" aria-live="polite">
          <Badge status={row.handoff_status} />
          <p>{handoffMessage(row)}</p>
          {row.cycle && <small className="block">Cycle {row.cycle}</small>}
          {row.next_run_at && <p>Next attempt {received(row.next_run_at)}</p>}
          {row.receipt_id && <small className="block">Receipt · {row.receipt_id}</small>}
          {row.handoff_status === 'HANDOFF_FAILED' &&
            row.action_id &&
            user.permissions.includes('handoff:retry') && (
              <RetryAction key={row.cycle} user={user} actionId={row.action_id} row={row} />
            )}
          <small className="block">Tracking ID · {row.tracking_id}</small>
        </div>
      )}
    </section>
  );
}

function handoffMessage(row: Decision) {
  switch (row.handoff_status) {
    case 'HANDOFF_ACCEPTED':
      return 'The workflow accepted the handoff. Customer delivery is unconfirmed.';
    case 'HANDOFF_FAILED':
      return 'The workflow handoff failed.';
    case 'RETRY_SCHEDULED':
      return 'A new handoff attempt is scheduled.';
    case 'UNKNOWN':
      return 'Verify the workflow outcome before attempting another handoff.';
    default:
      return 'Waiting for workflow acceptance.';
  }
}

function Summary({ row }: { row: Decision }) {
  const fields: Record<string, string> = {
    Customer: row.customer_ref,
    Decision: row.decision,
    'Source reasons': row.reason_codes.join(', '),
    'Recommended action': row.recommended_action,
    'Approval required': 'Yes',
  };
  if (row.rejection_reason)
    fields['Rejection reason'] =
      rejectionReasons[row.rejection_reason as keyof typeof rejectionReasons] ??
      row.rejection_reason;
  if (row.comment) fields.Comment = row.comment;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2>Recommendation</h2>
        <Badge status={row.status} />
      </div>
      <dl>
        {Object.entries(fields).map(([name, value]) => (
          <div key={name} className="flex flex-wrap justify-between gap-2 border-b py-3">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

type Props = { user: User; id: string };

export function DecisionPage(props: Props) {
  if (!z.uuid().safeParse(props.id).success) return <h1>Decision not found</h1>;
  return <Detail {...props} />;
}

function Detail({ user, id }: Props) {
  const { search } = useLocation();
  const client = useQueryClient();
  const query = useDecision(user, id);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [id]);
  const key = detailKey(user, id);
  const review = useMutation({
    mutationFn: (input: Review) => submitReview(id, input),
    onMutate: async () => {
      await client.cancelQueries({ queryKey: key });
    },
    onSuccess: (row) => {
      const active = snapshot();
      if (typeof active !== 'object' || active.id !== user.id) return;
      client.setQueryData(key, row);
      setNotice(row.status === 'APPROVED' ? 'Approval saved.' : 'Rejection saved.');
    },
    onError: async (error, input) => {
      const active = snapshot();
      if (typeof active !== 'object' || active.id !== user.id) return;
      setChecking(true);
      const conflict = error instanceof ApiError && error.status === 409;
      setNotice(
        conflict
          ? 'Another manager already reviewed this decision.'
          : input.action === 'approve'
            ? 'Checking approval status…'
            : 'Checking rejection status…',
      );
      const result = await query.refetch();
      setChecking(false);
      if (!conflict)
        setNotice(
          result.isError
            ? 'Could not verify the review. Refresh before trying again.'
            : result.data?.status === 'PENDING_APPROVAL'
              ? 'The decision is still pending. Check the details before trying again.'
              : 'Review confirmed from the saved decision.',
        );
    },
    onSettled: () => {
      void client.invalidateQueries({
        queryKey: workspaceKey(user),
        predicate: (q) => q.queryKey[3] !== 'decision',
      });
      requestAnimationFrame(() => heading.current?.focus());
    },
  });

  if (query.error instanceof ApiError && query.error.status === 404)
    return (
      <>
        <h1>Decision not found</h1>
        <Link to={routes.decisions}>Recommendations</Link>
      </>
    );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 tabIndex={-1} ref={heading}>
            Decision {id.slice(0, 8)}
          </h1>
          <small>{id}</small>
        </div>
        <Button asChild variant="outline">
          <Link to={routes.decisions + search}>Recommendations</Link>
        </Button>
      </div>
      {notice && (
        <p role="status" className="rounded-lg bg-accent p-3 text-link">
          {notice}
        </p>
      )}
      <QueryState data={query.data} failed={query.isError} retry={query.refetch}>
        {(row) => (
          <div className="charts">
            <section className="surface p-5">
              <Summary row={row} />
              {row.status === 'PENDING_APPROVAL' &&
                (user.permissions.includes('decision:approve') ||
                  user.permissions.includes('decision:reject')) && (
                  <>
                    <p className="mt-4 rounded-lg bg-accent p-3 text-link">
                      Approval schedules this action for the external workflow.
                    </p>
                    {!checking && !query.isError && !review.isError && (
                      <ReviewActions
                        user={user}
                        row={row}
                        busy={review.isPending}
                        submit={review.mutate}
                      />
                    )}
                    {review.isError && !query.isError && (
                      <Button className="mt-3" onClick={() => review.reset()}>
                        Resume review
                      </Button>
                    )}
                  </>
                )}
            </section>
            <Activity row={row} user={user} />
          </div>
        )}
      </QueryState>
    </>
  );
}
