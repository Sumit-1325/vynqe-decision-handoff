import type { ReactNode } from 'react';
import { statuses, type Status } from '@/constants/statuses';
export { toast } from 'sonner';

export function Badge({ status }: { status: Status }) {
  const [label, tone] = statuses[status];
  return (
    <span className="badge" data-tone={tone}>
      {label}
    </span>
  );
}

export function Skeleton() {
  return (
    <div role="status" className="surface p-5">
      <span className="sr-only">Loading</span>
      <div className="h-24 rounded-lg bg-accent motion-safe:animate-pulse" />
    </div>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-lg p-4" data-tone="danger">
      {children}
    </div>
  );
}
