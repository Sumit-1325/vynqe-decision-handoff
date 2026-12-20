import { useQuery } from '@tanstack/react-query';
import { getHistory, type Entry } from '@/api/audit.api';
import type { User } from '@/api/auth.api';
import type { Decision } from '@/api/decisions.api';
import { QueryState, Timeline } from '@/components/shared/Content';
import { received, actionLabel } from '../decisions/format';
import { workspaceKey, unfinished } from '../decisions/queries';

function describe(item: Entry) {
  if (!item.attempt) return actionLabel(item.event) + ' · ' + item.actor;
  const result = item.http_status
    ? 'HTTP ' + item.http_status
    : item.finished_at
      ? 'No HTTP response'
      : 'In progress';
  return [
    'Cycle ' + item.cycle + ' · Attempt ' + item.attempt + ' · ' + item.actor,
    result,
    item.error_class &&
      item.error_class !== 'HTTP_' + item.http_status &&
      actionLabel(item.error_class),
    item.next_retry_at && 'Retry scheduled for ' + received(item.next_retry_at),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function ActivityTimeline({ user, row }: { user: User; row: Decision }) {
  const query = useQuery({
    queryKey: [
      ...workspaceKey(user),
      'history',
      row.id,
      row.status,
      row.handoff_status,
      row.cycle,
      row.next_run_at,
    ],
    queryFn: ({ signal }) => getHistory(row.id, signal),
    staleTime: 0,
    refetchInterval: unfinished(row) ? 4000 : false,
  });

  return (
    <QueryState data={query.data} failed={query.isError} retry={query.refetch}>
      {({ items }) =>
        items.length ? (
          <Timeline
            events={items.map((item) => ({
              id: item.id,
              label: describe(item),
              time: received(item.occurred_at),
            }))}
          />
        ) : (
          <p>No activity recorded.</p>
        )
      }
    </QueryState>
  );
}
