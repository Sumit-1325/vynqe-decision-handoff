import type { ReactElement, ReactNode } from 'react';
import { Button } from '../ui/button';
import { Dialog, DialogClose } from '../ui/dialog';
import { Alert, Skeleton } from '../ui/feedback';

export function StatCard({
  title,
  value,
  hint,
  icon,
  tone,
}: {
  title: string;
  value: number;
  hint: string;
  icon: ReactNode;
  tone: string;
}) {
  return (
    <section className="surface stat-card relative flex min-h-32 flex-col justify-between p-4 max-[801px]:p-3">
      <strong className="max-[801px]:text-sm">{title}</strong>
      <span className="desktop-only absolute top-4 right-4 rounded-xl p-2.5" data-tone={tone}>
        {icon}
      </span>
      <b className="text-[32px] leading-tight tracking-tight tabular-nums">{value}</b>
      <small>{hint}</small>
    </section>
  );
}

export function EmptyState({ title, action }: { title: string; action: ReactNode }) {
  return (
    <div className="space-y-3 p-8 text-center">
      <h2>{title}</h2>
      {action}
    </div>
  );
}

export function Timeline({ events }: { events: { id: string; label: string; time: string }[] }) {
  return (
    <ol className="activity-list">
      {events.map((event) => (
        <li key={event.id}>
          <strong>{event.label}</strong>
          <small className="block">{event.time}</small>
        </li>
      ))}
    </ol>
  );
}

type Confirmation = {
  trigger: ReactElement;
  title: string;
  description: string;
  action: string;
  confirm: () => void;
};
export function ConfirmDialog({ trigger, title, description, action, confirm }: Confirmation) {
  return (
    <Dialog {...{ trigger, title, description }}>
      <div className="flex flex-wrap justify-end gap-2">
        <DialogClose asChild>
          <Button variant="outline">Cancel</Button>
        </DialogClose>
        <DialogClose asChild>
          <Button onClick={confirm}>{action}</Button>
        </DialogClose>
      </div>
    </Dialog>
  );
}

type QueryProps<T> = {
  data: T | undefined;
  failed: boolean;
  retry: () => void;
  children: (value: T) => ReactNode;
};
export function QueryState<T>({ data, failed, retry, children }: QueryProps<T>) {
  if (data === undefined && !failed) return <Skeleton />;
  return (
    <>
      {failed && (
        <Alert>
          {data === undefined
            ? 'Unable to load results.'
            : 'Refresh failed. Showing earlier results.'}{' '}
          <Button variant="outline" onClick={retry}>
            Retry
          </Button>
        </Alert>
      )}
      {data !== undefined && children(data)}
    </>
  );
}
