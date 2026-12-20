import { ScopeFilters, selectionParams } from './ScopeFilters';
import { Link } from 'react-router-dom';
import { useFilters, CursorPages } from '@/components/shared/CursorPages';
import { ArrowRight, Zap } from 'lucide-react';
import type { User } from '@/api/auth.api';
import { reviews, handoffs, type Decision } from '@/api/decisions.api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/feedback';
import { Select } from '@/components/ui/fields';
import { EmptyState, QueryState } from '@/components/shared/Content';
import { DataTable, SearchBar, type Column } from '@/components/shared/Records';
import { statuses } from '@/constants/statuses';
import { routes } from '@/constants/routes';
import { received, actionLabel } from './format';
import { useDecisions } from './queries';

function Stage({ row }: { row: Decision }) {
  return (
    <div className="flex flex-wrap gap-1">
      <Badge status={row.status} />
      {row.handoff_status && <Badge status={row.handoff_status} />}
    </div>
  );
}

export function Recommendations({ user, compact = false }: { user: User; compact?: boolean }) {
  const { params, change, reset } = useFilters();
  const pending = new URLSearchParams({ review_status: 'PENDING_APPROVAL' });
  selectionParams(params).forEach((value, key) => pending.set(key, value));
  const query = useDecisions(user, compact ? pending + '&limit=4' : params.toString());
  const canReview =
    user.permissions.includes('decision:approve') || user.permissions.includes('decision:reject');

  function open(row: Decision) {
    return (
      <Button asChild variant="link">
        <Link to={routes.decisions + '/' + row.id + (compact ? '' : '?' + params.toString())}>
          {canReview && row.status === 'PENDING_APPROVAL' ? 'Review' : 'View'}
        </Link>
      </Button>
    );
  }

  const columns: Column<Decision>[] = [
    {
      label: 'Decision',
      render: (row) => (
        <strong className="font-mono text-sm text-muted-foreground" title={row.id}>
          {row.id.slice(0, 8)}
        </strong>
      ),
    },
    { label: 'Customer', render: (row) => row.customer_ref },
    {
      label: 'Recommended action',
      render: (row) => (
        <span className="flex items-center gap-2 font-medium">
          <span className="rounded-lg bg-accent p-2 text-link">
            <Zap />
          </span>
          {actionLabel(row.recommended_action)}
        </span>
      ),
    },
    { label: 'Received', render: (row) => received(row.created_at) },
    { label: 'Status', render: (row) => <Stage row={row} /> },
    { label: 'Action', render: open },
  ];

  function card(row: Decision) {
    return (
      <>
        <div className="flex items-center justify-between gap-2">
          <strong>
            {row.id.slice(0, 8)} · {row.customer_ref}
          </strong>
          {open(row)}
        </div>
        <p className="mb-2">{actionLabel(row.recommended_action)}</p>
        <Stage row={row} />
        <small>{received(row.created_at)}</small>
      </>
    );
  }

  return (
    <section className="surface">
      {compact ? (
        <div className="flex min-h-16 flex-wrap items-center justify-between gap-2 px-4">
          <h2>Pending recommendations</h2>
          <Button asChild variant="link">
            <Link to={routes.decisions + '?' + pending}>
              View all <ArrowRight />
            </Link>
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-auto">
            <SearchBar value={params.get('q') ?? ''} onChange={(value) => change('q', value)} />
          </div>
          <Select
            aria-label="Review status"
            value={params.get('review_status') ?? ''}
            onChange={(e) => change('review_status', e.target.value)}
          >
            <option value="">All reviews</option>
            {reviews.map((s) => (
              <option key={s} value={s}>
                {statuses[s][0]}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Handoff status"
            value={params.get('handoff_status') ?? ''}
            onChange={(e) => change('handoff_status', e.target.value)}
          >
            <option value="">All handoffs</option>
            {handoffs.map((s) => (
              <option key={s} value={s}>
                {statuses[s][0]}
              </option>
            ))}
          </Select>
          <Button variant="link" onClick={reset}>
            Reset
          </Button>
        </div>
      )}
      {!compact && <ScopeFilters key={params.toString()} />}
      <QueryState data={query.data} failed={query.isError} retry={query.refetch}>
        {(page) =>
          page.items.length ? (
            <>
              <DataTable name="Recommendations" rows={page.items} columns={columns} card={card} />
              {!compact && <CursorPages next={page.next_cursor} />}
            </>
          ) : (
            <EmptyState
              title={compact ? 'No pending recommendations' : 'No matching recommendations'}
              action={
                compact ? (
                  <Button variant="link" onClick={() => query.refetch()}>
                    Refresh
                  </Button>
                ) : (
                  <Button onClick={reset}>Clear filters</Button>
                )
              }
            />
          )
        }
      </QueryState>
    </section>
  );
}
