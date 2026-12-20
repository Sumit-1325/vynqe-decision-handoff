import { ScopeFilters, selectionParams } from '../decisions/ScopeFilters';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Clock, Check, X, TriangleAlert, Building2 } from 'lucide-react';
import type { User } from '@/api/auth.api';
import { dashboard } from '@/api/dashboard.api';
import { StatCard, QueryState } from '@/components/shared/Content';
import { availableLinks } from '@/constants/navigation';
import { routes } from '@/constants/routes';
import { Recommendations } from '../decisions/Recommendations';
import { workspaceKey } from '../decisions/queries';
import { Charts } from './Charts';

export function Dashboard({ user }: { user: User }) {
  const [params] = useSearchParams();
  const platform = user.permissions.includes('platform:read');
  const selection = selectionParams(params);
  const search = platform ? '' : selection.toString();
  const selected = search ? '&' + search : '';
  const range = selection.has('from')
    ? selection.get('from') + ' to ' + selection.get('to') + ' UTC'
    : 'All time';

  const query = useQuery({
    queryKey: [...workspaceKey(user), 'dashboard', search],
    queryFn: ({ signal }) => dashboard(signal, search),
    staleTime: 0,
    refetchInterval: 30000,
  });

  const title = platform
    ? 'Platform dashboard'
    : user.role === 'ORG_ADMIN'
      ? 'Organization dashboard'
      : user.role === 'MANAGER'
        ? 'Review dashboard'
        : 'Workspace dashboard';

  return (
    <>
      <div className="dashboard-heading">
        <div>
          <h1>{title}</h1>
          {query.data?.scope === 'tenant' && (
            <p className="mt-1 text-sm text-muted-foreground">
              {query.data.pending} awaiting review · {range}
            </p>
          )}
        </div>
        {!platform && (
          <section className="surface dashboard-filters">
            <ScopeFilters key={search} />
          </section>
        )}
      </div>
      <QueryState data={query.data} failed={query.isError} retry={query.refetch}>
        {(data) => {
          if (data.scope === 'platform')
            return (
              <>
                <div className="metrics platform-metrics">
                  <StatCard
                    title="Organizations"
                    value={data.organizations}
                    hint="All workspaces"
                    icon={<Building2 />}
                    tone="retry"
                  />
                  <StatCard
                    title="Active"
                    value={data.active}
                    hint="Enabled workspaces"
                    icon={<Check />}
                    tone="success"
                  />
                  <StatCard
                    title="Suspended"
                    value={data.suspended}
                    hint="Paused workspaces"
                    icon={<Clock />}
                    tone="pending"
                  />
                </div>
                <div className="flex flex-wrap gap-4">
                  {availableLinks(user.permissions)
                    .filter((item) => item.path !== routes.dashboard)
                    .map(({ path, label }) => (
                      <Link className="surface p-5 font-bold text-link" key={path} to={path}>
                        {label}
                      </Link>
                    ))}
                </div>
              </>
            );
          return (
            <>
              <div className="metrics">
                <Link to={'/decisions?review_status=PENDING_APPROVAL' + selected}>
                  <StatCard
                    title="Pending"
                    value={data.pending}
                    hint="Awaiting review"
                    icon={<Clock />}
                    tone="pending"
                  />
                </Link>
                <Link to={'/decisions?review_status=APPROVED' + selected}>
                  <StatCard
                    title="Approved"
                    value={data.approved}
                    hint="Reviewed decisions"
                    icon={<Check />}
                    tone="success"
                  />
                </Link>
                <Link to={'/decisions?review_status=REJECTED' + selected}>
                  <StatCard
                    title="Rejected"
                    value={data.rejected}
                    hint="With a reason"
                    icon={<X />}
                    tone="danger"
                  />
                </Link>
                <Link
                  to={
                    user.permissions.includes('failure:read')
                      ? routes.failed + selected
                      : '/decisions?handoff_status=HANDOFF_FAILED' + selected
                  }
                >
                  <StatCard
                    title="Failed handoffs"
                    value={data.failed}
                    hint={'Of ' + data.approved + ' approvals'}
                    icon={<TriangleAlert />}
                    tone="danger"
                  />
                </Link>
              </div>
              <Charts totals={data} range={range} />
            </>
          );
        }}
      </QueryState>
      {!platform && <Recommendations user={user} compact />}
    </>
  );
}
