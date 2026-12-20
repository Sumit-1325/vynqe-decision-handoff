import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { User } from '@/api/auth.api';
import { getAudit, type Entry } from '@/api/audit.api';
import { EmptyState, QueryState } from '@/components/shared/Content';
import { CursorPages, useFilters } from '@/components/shared/CursorPages';
import { DataTable, type Column } from '@/components/shared/Records';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/fields';
import { routes } from '@/constants/routes';
import { received, actionLabel } from '../decisions/format';
import { workspaceKey } from '../decisions/queries';

const events = [
  'DECISION_CREATED',
  'DECISION_APPROVED',
  'DECISION_REJECTED',
  'MANUAL_RETRY',
  'HANDOFF_ACCEPTED',
  'HANDOFF_FAILED',
  'RETRY_SCHEDULED',
  'UNKNOWN',
  'ORGANIZATION_CREATED',
  'INVITATION_CREATED',
  'INVITATION_RESENT',
  'INVITATION_REVOKED',
  'INVITATION_ACCEPTED',
  'USER_CREATED',
  'USER_UPDATED',
  'WEBHOOK_UPDATED',
];

function reference(row: Entry) {
  return row.decision_id ? (
    <Link className="text-link underline" to={routes.decisions + '/' + row.decision_id}>
      Decision {row.decision_id.slice(0, 8)}
    </Link>
  ) : null;
}

const columns: Column<Entry>[] = [
  { label: 'Time', render: (r) => received(r.occurred_at) },
  { label: 'Event', render: (r) => <strong>{actionLabel(r.event)}</strong> },
  { label: 'Actor', render: (r) => r.actor },
  { label: 'Tracking ID', render: (r) => r.tracking_id ?? '—' },
  { label: 'Decision', render: reference },
];

function card(row: Entry) {
  return (
    <div className="space-y-1">
      <strong>{actionLabel(row.event)}</strong>
      <p>
        {row.actor} · {received(row.occurred_at)}
      </p>
      {row.tracking_id && <p>Tracking ID · {row.tracking_id}</p>}
      {reference(row)}
    </div>
  );
}

export function AuditPage({ user }: { user: User }) {
  const { params, change, reset } = useFilters();
  const search = params.toString();
  const query = useQuery({
    queryKey: [...workspaceKey(user), 'audit', search],
    queryFn: ({ signal }) => getAudit(search, signal),
    staleTime: 0,
  });

  return (
    <>
      <h1>Audit logs</h1>
      <section className="surface">
        <div className="flex flex-wrap items-center gap-3 p-4">
          <Select
            aria-label="Event type"
            value={params.get('event') ?? ''}
            onChange={(e) => change('event', e.target.value)}
          >
            <option value="">All events</option>
            {events.map((event) => (
              <option key={event} value={event}>
                {actionLabel(event)}
              </option>
            ))}
          </Select>
          <Button variant="outline" onClick={() => query.refetch()}>
            Refresh
          </Button>
        </div>
        <QueryState data={query.data} failed={query.isError} retry={query.refetch}>
          {(page) =>
            page.items.length ? (
              <>
                <DataTable name="Audit logs" columns={columns} rows={page.items} card={card} />
                <CursorPages next={page.next_cursor} />
              </>
            ) : (
              <EmptyState
                title="No matching events"
                action={<Button onClick={reset}>Clear filters</Button>}
              />
            )
          }
        </QueryState>
      </section>
    </>
  );
}
