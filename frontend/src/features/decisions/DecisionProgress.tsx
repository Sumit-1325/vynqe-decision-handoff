import {
  Check,
  CircleHelp,
  Clock3,
  Inbox,
  RotateCw,
  TriangleAlert,
  Webhook,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Decision } from '@/api/decisions.api';

type Step = {
  label: string;
  detail: string;
  icon: LucideIcon;
  tone?: 'pending' | 'success' | 'danger' | 'retry';
};

function handoff(row: Decision): Step {
  const label = 'Webhook';

  switch (row.handoff_status) {
    case 'HANDOFF_ACCEPTED':
      return { label, detail: 'Receipt received', icon: Check, tone: 'success' };
    case 'HANDOFF_FAILED':
      return { label, detail: 'Attempt failed', icon: TriangleAlert, tone: 'danger' };
    case 'UNKNOWN':
      return { label, detail: 'Verify outcome', icon: CircleHelp, tone: 'pending' };
    case 'RETRY_SCHEDULED':
      return { label, detail: 'Retry planned', icon: RotateCw, tone: 'retry' };
    default:
      return row.status === 'APPROVED'
        ? { label, detail: 'In progress', icon: Webhook, tone: 'retry' }
        : { label, detail: row.status === 'REJECTED' ? 'Skipped' : 'Not started', icon: Webhook };
  }
}

export function DecisionProgress({ row }: { row: Decision }) {
  const review: Step =
    row.status === 'PENDING_APPROVAL'
      ? { label: 'Review', detail: 'Awaiting decision', icon: Clock3, tone: 'pending' }
      : row.status === 'REJECTED'
        ? { label: 'Review', detail: 'Declined', icon: X, tone: 'danger' }
        : { label: 'Review', detail: 'Approved', icon: Check, tone: 'success' };

  const steps: Step[] = [
    { label: 'Recommendation', detail: 'Received', icon: Inbox, tone: 'success' },
    review,
    handoff(row),
  ];

  return (
    <ol className="surface decision-progress" aria-label="Decision progress">
      {steps.map(({ label, detail, icon: Icon, tone }) => (
        <li key={label}>
          <span className="rounded-full bg-accent p-2.5 text-link" data-tone={tone}>
            <Icon />
          </span>
          <div>
            <strong className="block text-sm">{label}</strong>
            <small>{detail}</small>
          </div>
        </li>
      ))}
    </ol>
  );
}
