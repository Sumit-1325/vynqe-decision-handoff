import { lazy, Suspense, useEffect } from 'react';
import { PageErrorBoundary } from './PageErrorBoundary';
import { Link, useLocation } from 'react-router-dom';
import { roleNames, type User } from '@/api/auth.api';
import { logout } from '@/api/session';
import { availableLinks, navigation, navigationPath } from '@/constants/navigation';
import { routes } from '@/constants/routes';
import { AppLayout } from '@/layouts/AppLayout';
import { Button } from '@/components/ui/button';

const QueuePage = lazy(() =>
  import('@/features/queue/QueuePage').then((module) => ({ default: module.QueuePage })),
);
const OrganizationsPage = lazy(() =>
  import('@/features/administration/OrganizationsPage').then((module) => ({
    default: module.OrganizationsPage,
  })),
);
const UsersPage = lazy(() =>
  import('@/features/administration/UsersPage').then((module) => ({ default: module.UsersPage })),
);
const WebhookPage = lazy(() =>
  import('@/features/settings/WebhookPage').then((module) => ({ default: module.WebhookPage })),
);
const AuditPage = lazy(() =>
  import('@/features/audit/AuditPage').then((module) => ({ default: module.AuditPage })),
);
const Handoffs = lazy(() =>
  import('@/features/handoffs/Handoffs').then((module) => ({ default: module.Handoffs })),
);
const Dashboard = lazy(() =>
  import('@/features/dashboard/Dashboard').then((module) => ({ default: module.Dashboard })),
);
const Recommendations = lazy(() =>
  import('@/features/decisions/Recommendations').then((module) => ({
    default: module.Recommendations,
  })),
);
const DecisionPage = lazy(() =>
  import('@/features/decisions/DecisionPage').then((module) => ({ default: module.DecisionPage })),
);
const Profile = lazy(() =>
  import('@/features/profile/Profile').then((module) => ({ default: module.Profile })),
);

function Message({ title, detail }: { title: string; detail: string }) {
  return (
    <section className="surface space-y-4 px-5 py-16 text-center">
      <h1>{title}</h1>
      <p className="text-muted-foreground">{detail}</p>
      <Button asChild>
        <Link to={routes.dashboard}>Back to dashboard</Link>
      </Button>
    </section>
  );
}

function resolve(user: User, pathname: string, search: string) {
  const path = navigationPath(pathname, search);
  const allowed = availableLinks(user.permissions);
  const current = allowed.find((item) => item.path === path);
  const profile = path === routes.profile;
  const known = profile || navigation.some((item) => item.path === path);
  const permitted = profile ? user.permissions.includes('profile:read') : !!current;

  if (path === routes.denied || (known && !permitted)) {
    return {
      title: 'Access denied',
      content: (
        <Message title="Access denied" detail="Your role does not have access to this page." />
      ),
    };
  }
  if (profile) return { title: 'Profile', content: <Profile user={user} /> };
  if (!current)
    return {
      title: 'Page missing',
      content: (
        <Message title="Page not found" detail="Check the address or return to your dashboard." />
      ),
    };

  if (path === routes.organizations)
    return { title: current.label, content: <OrganizationsPage user={user} /> };
  if (path === routes.users) return { title: current.label, content: <UsersPage user={user} /> };
  if (path === routes.webhook)
    return { title: current.label, content: <WebhookPage user={user} /> };

  if (path === routes.queue) return { title: current.label, content: <QueuePage user={user} /> };
  if (path === routes.audit) return { title: current.label, content: <AuditPage user={user} /> };
  if (pathname === routes.handoffs)
    return { title: current.label, content: <Handoffs user={user} /> };
  if (path === routes.dashboard) {
    return { title: roleNames[user.role] + ' dashboard', content: <Dashboard user={user} /> };
  }
  if (path === routes.decisions && pathname !== path) {
    const id = pathname.slice(routes.decisions.length + 1);
    return { title: 'Decision details', content: <DecisionPage key={id} user={user} id={id} /> };
  }
  if (pathname === routes.decisions) {
    return {
      title: current.label,
      content: (
        <>
          <h1>Recommendations</h1>
          <Recommendations user={user} />
        </>
      ),
    };
  }

  return {
    title: current.label,
    content: <Message title={current.label} detail="This page is not available yet." />,
  };
}

export function ProtectedWorkspace({ user }: { user: User }) {
  const { pathname, search } = useLocation();
  const page = resolve(user, pathname, search);
  useEffect(() => {
    document.title = page.title + ' · Vynqe';
    return () => {
      document.title = 'Vynqe · Decision handoff';
    };
  }, [page.title]);

  const workspace = {
    name: user.name,
    role: roleNames[user.role],
    organization: user.organization_name ?? 'Vynqe',
    permissions: user.permissions,
  };

  return (
    <AppLayout user={workspace} title={page.title} onSignOut={logout}>
      <PageErrorBoundary key={pathname}>
        <Suspense fallback={<p role="status">Loading {page.title}…</p>}>{page.content}</Suspense>
      </PageErrorBoundary>
    </AppLayout>
  );
}
