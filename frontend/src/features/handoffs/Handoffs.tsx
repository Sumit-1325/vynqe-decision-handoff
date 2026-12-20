import { ScopeFilters, selectionParams } from '../decisions/ScopeFilters';
import { Link } from 'react-router-dom';
import type { User } from '@/api/auth.api';
import { handoffs, type Decision } from '@/api/decisions.api';
import { EmptyState, QueryState } from '@/components/shared/Content';
import { CursorPages, useFilters } from '@/components/shared/CursorPages';
import { DataTable, SearchBar, type Column } from '@/components/shared/Records';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/feedback';
import { Select } from '@/components/ui/fields';
import { routes } from '@/constants/routes';
import { statuses } from '@/constants/statuses';
import { received, actionLabel } from '../decisions/format';
import { useDecisions } from '../decisions/queries';
import { RetryAction } from '../decisions/RetryAction';

function tracking(row: Decision) {
  return (
    <>
      <strong>{row.customer_ref}</strong>
      <small className="block">{row.tracking_id}</small>
    </>
  );
}

function outcome(row: Decision) {
  return (
    <>
      {row.handoff_status && <Badge status={row.handoff_status} />}
      {row.next_run_at && <small className="block">Next attempt {received(row.next_run_at)}</small>}
      {row.handoff_status === 'UNKNOWN' && (
        <small className="block">
          Verify acceptance with the workflow operator before taking action.
        </small>
      )}
      {row.receipt_id && <small className="block">Receipt · {row.receipt_id}</small>}
    </>
  );
}

function attempts(row: Decision) {
  const response = row.last_http_status
    ? 'HTTP ' + row.last_http_status
    : row.last_error
      ? actionLabel(row.last_error)
      : row.attempt_count
        ? 'In progress'
        : 'Awaiting dispatch';
  return (
    <>
      {row.attempt_count ?? 0} {row.attempt_count === 1 ? 'attempt' : 'attempts'}
      <small className="block">{response}</small>
    </>
  );
}

export function Handoffs({ user }: { user: User }) {
  const { params, change, reset } = useFilters();
  const status = params.get('status') ?? '';
  const filters = new URLSearchParams({ review_status: 'APPROVED' });
  selectionParams(params).forEach((value, key) => filters.set(key, value));
  if (status) filters.set('handoff_status', status);
  for (const key of ['q', 'cursor']) {
    const value = params.get(key);
    if (value) filters.set(key, value);
  }

  const query = useDecisions(user, filters.toString());
  const failed = status === 'HANDOFF_FAILED';
  const title = failed ? 'Failed handoffs' : 'Handoff history';

  function controls(row: Decision) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="link">
          <Link to={routes.decisions + '/' + row.id}>View</Link>
        </Button>
        {row.handoff_status === 'HANDOFF_FAILED' &&
          row.action_id &&
          user.permissions.includes('handoff:retry') && (
            <RetryAction key={row.cycle} actionId={row.action_id} user={user} row={row} />
          )}
      </div>
    );
  }

  const columns: Column<Decision>[] = [
    { label: 'Customer / tracking ID', render: tracking },
    {
      label: 'Approved by',
      render: (r) => (
        <>
          {r.reviewer_name}
          <small className="block">{r.reviewed_at && received(r.reviewed_at)}</small>
        </>
      ),
    },
    { label: 'Action', render: (r) => actionLabel(r.recommended_action) },
    { label: 'Last response', render: attempts },
    { label: 'Status', render: outcome },
    { label: 'Details', render: controls },
  ];

  function card(row: Decision) {
    return (
      <div className="space-y-2">
        <div>{tracking(row)}</div>
        <p>
          {actionLabel(row.recommended_action)} · {row.reviewer_name}
        </p>
        <small>{row.reviewed_at && received(row.reviewed_at)}</small>
        <div>{attempts(row)}</div>
        {outcome(row)}
        {controls(row)}
      </div>
    );
  }

  return (
    <>
      <h1>{title}</h1>
      <p>Workflow acceptance does not confirm customer delivery.</p>
      <section className="surface">
        <div className="flex flex-wrap items-center gap-3 p-4">
          <SearchBar value={params.get('q') ?? ''} onChange={(v) => change('q', v)} />
          <Select
            aria-label="Handoff status"
            value={status}
            onChange={(e) => change('status', e.target.value)}
          >
            <option value="">All handoffs</option>
            {handoffs
              .filter((s) => s !== 'HANDOFF_FAILED' || user.permissions.includes('failure:read'))
              .map((s) => (
                <option key={s} value={s}>
                  {statuses[s][0]}
                </option>
              ))}
          </Select>
          <Button variant="link" onClick={reset}>
            Reset
          </Button>
        </div>
        <ScopeFilters key={params.toString()} />
        <QueryState data={query.data} failed={query.isError} retry={query.refetch}>
          {(page) =>
            page.items.length ? (
              <>
                <DataTable name={title} rows={page.items} columns={columns} card={card} />
                <CursorPages next={page.next_cursor} />
              </>
            ) : (
              <EmptyState
                title="No matching handoffs"
                action={<Button onClick={reset}>Clear filters</Button>}
              />
            )
          }
        </QueryState>
      </section>
    </>
  );
}
