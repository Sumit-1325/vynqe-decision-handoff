import {
  LayoutDashboard,
  ClipboardList,
  History,
  TriangleAlert,
  ScrollText,
  Users,
  Webhook,
  Building2,
  Activity,
} from 'lucide-react';
import { routes } from './routes';
import type { Permission } from './permissions';

export const navigation = [
  {
    label: 'Dashboard',
    path: routes.dashboard,
    icon: LayoutDashboard,
    access: ['dashboard:read', 'platform:read'],
  },
  {
    label: 'Recommendations',
    path: routes.decisions,
    icon: ClipboardList,
    access: ['decision:read'],
  },
  { label: 'Handoff history', path: routes.handoffs, icon: History, access: ['history:read'] },
  { label: 'Failed handoffs', path: routes.failed, icon: TriangleAlert, access: ['failure:read'] },
  { label: 'Audit logs', path: routes.audit, icon: ScrollText, access: ['audit:read'] },
  { label: 'Users', path: routes.users, icon: Users, access: ['users:manage'] },
  { label: 'Webhook settings', path: routes.webhook, icon: Webhook, access: ['webhook:manage'] },
  {
    label: 'Organizations',
    path: routes.organizations,
    icon: Building2,
    access: ['organizations:manage'],
  },
  { label: 'Queue monitoring', path: routes.queue, icon: Activity, access: ['queue:read'] },
] satisfies { label: string; path: string; icon: typeof Activity; access: Permission[] }[];

export function availableLinks(permissions: readonly Permission[]) {
  return navigation.filter((item) =>
    item.access.some((permission) => permissions.includes(permission)),
  );
}

export function navigationPath(path: string, search: string) {
  if (
    path === routes.handoffs &&
    new URLSearchParams(search).getAll('status').includes('HANDOFF_FAILED')
  )
    return routes.failed;
  if (/^\/decisions\/[^/]+$/.test(path)) return routes.decisions;
  return path;
}
