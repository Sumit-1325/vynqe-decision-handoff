import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { User } from '@/api/auth.api';
import { getQueue, type ProcessState } from '@/api/queue.api';
import { Button } from '@/components/ui/button';
import { QueryState } from '@/components/shared/Content';
import { workspaceKey } from '../decisions/queries';

const labels = {
  running: 'Running',
  interrupted: 'Interrupted',
  stale: 'Stale heartbeat',
  missing: 'No recent heartbeat',
};
const jobs = {
  waiting: 'Waiting',
  active: 'Active',
  delayed: 'Delayed',
  paused: 'Paused',
  failed: 'Retained failures',
};
const timestamp = (value: string) => new Date(value).toUTCString();

function ProcessCard({ title, process }: { title: string; process: ProcessState }) {
  return (
    <section className="surface space-y-2 p-5">
      <h2>{title}</h2>
      <strong className="block text-lg">{labels[process.state]}</strong>
      <small>
        {process.last_seen
          ? 'Last heartbeat ' + timestamp(process.last_seen)
          : 'No heartbeat recorded in the last minute.'}
      </small>
    </section>
  );
}

export function QueuePage({ user }: { user: User }) {
  const [automatic, setAutomatic] = useState(true);
  const query = useQuery({
    queryKey: [...workspaceKey(user), 'queue'],
    queryFn: ({ signal }) => getQueue(signal),
    staleTime: 0,
    refetchInterval: automatic ? 5000 : false,
    retry: false,
  });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Queue monitoring</h1>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setAutomatic(!automatic)}>
            {automatic ? 'Pause updates' : 'Resume updates'}
          </Button>
          <Button disabled={query.isFetching} onClick={() => query.refetch()}>
            Refresh
          </Button>
        </div>
      </div>
      <p>
        Platform totals across all organizations.{' '}
        {automatic ? 'Updates every 5 seconds.' : 'Automatic updates paused.'}
      </p>
      <QueryState
        data={query.isError ? undefined : query.data}
        failed={query.isError}
        retry={query.refetch}
      >
        {(data) =>
          !data.available ? (
            <section role="alert" className="surface space-y-2 p-5">
              <h2>Queue data unavailable</h2>
              <p>Redis could not confirm job counts or service health. Try refreshing.</p>
            </section>
          ) : (
            <>
              <section className="surface space-y-5 p-5">
                <h2>Handoff queue</h2>
                <dl className="grid grid-cols-2 gap-4 lg:grid-cols-5">
                  {Object.entries(data.counts).map(([key, value]) => (
                    <div key={key} className="rounded-lg bg-accent p-3">
                      <dt>{jobs[key as keyof typeof jobs]}</dt>
                      <dd className="mt-2 text-2xl font-bold">{value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-sm text-muted-foreground">
                  Only jobs currently in Redis are counted. Completed and failed jobs are removed
                  automatically. Workflow failures remain in the organization’s handoff history.
                </p>
                <small>Checked {timestamp(data.observed_at)}</small>
              </section>
              <div className="grid gap-4 md:grid-cols-2">
                <ProcessCard title="Worker" process={data.worker} />
                <ProcessCard title="Publisher" process={data.publisher} />
              </div>
              <p className="text-sm text-muted-foreground">
                Heartbeats are stale after 15 seconds and expire after one minute.
              </p>
            </>
          )
        }
      </QueryState>
    </>
  );
}
