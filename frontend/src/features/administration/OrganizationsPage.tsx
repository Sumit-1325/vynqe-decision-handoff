import { useQuery } from '@tanstack/react-query';
import type { User } from '@/api/auth.api';
import {
  listOrganizations,
  provision,
  setOrganizationStatus,
  type Organization,
} from '@/api/organizations.api';
import { QueryState } from '@/components/shared/Content';
import { DataTable, type Column } from '@/components/shared/Records';
import { Input } from '@/components/ui/fields';
import { received } from '../decisions/format';
import { workspaceKey } from '../decisions/queries';
import { AccountFields, account } from './AccountFields';
import { AdminDialog } from './AdminDialog';

export function OrganizationsPage({ user }: { user: User }) {
  const query = useQuery({
    queryKey: [...workspaceKey(user), 'organizations'],
    queryFn: ({ signal }) => listOrganizations(signal),
    staleTime: 0,
  });

  function access(row: Organization) {
    const active = row.status === 'ACTIVE';
    const action = active ? 'Suspend' : 'Restore';
    return (
      <AdminDialog
        user={user}
        variant="outline"
        trigger={action}
        title={action + ' ' + row.name + '?'}
        description={
          active
            ? 'Sign out all members, block new recommendations and pause pending handoffs.'
            : 'Allow fresh sign-ins and resume pending handoffs. Previous sessions stay revoked.'
        }
        confirm={action + ' organization'}
        conflict="Refresh the organization list and try again."
        save={() => setOrganizationStatus(row.id, active ? 'SUSPENDED' : 'ACTIVE')}
      />
    );
  }

  const columns: Column<Organization>[] = [
    { label: 'Organization', render: (r) => <strong>{r.name}</strong> },
    { label: 'Slug', render: (r) => r.slug },
    { label: 'Created', render: (r) => received(r.created_at) },
    { label: 'Status', render: (r) => (r.status === 'ACTIVE' ? 'Active' : 'Suspended') },
    { label: 'Manage', render: access },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Organizations</h1>
        <AdminDialog
          user={user}
          trigger="Add organization"
          title="Add organization"
          description="Create a workspace with its first administrator and approved workflow destination."
          confirm="Create organization"
          conflict="The slug or administrator email is already in use."
          save={(form) =>
            provision({
              name: String(form.get('organization')),
              slug: String(form.get('slug')),
              admin: account(form),
            })
          }
        >
          <label className="grid gap-1">
            Organization name
            <Input name="organization" required maxLength={120} />
          </label>
          <label className="grid gap-1">
            Slug
            <Input
              name="slug"
              required
              maxLength={63}
              pattern="[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*"
              placeholder="north-retail"
            />
          </label>
          <h3>First administrator</h3>
          <AccountFields />
        </AdminDialog>
      </div>
      <section className="surface">
        <QueryState data={query.data} failed={query.isError} retry={query.refetch}>
          {(page) =>
            page.items.length ? (
              <DataTable
                name="Organizations"
                columns={columns}
                rows={page.items}
                card={(row) => (
                  <div className="space-y-2">
                    <strong>{row.name}</strong>
                    <p>
                      {row.slug} · {row.status === 'ACTIVE' ? 'Active' : 'Suspended'}
                    </p>
                    <small className="block">{received(row.created_at)}</small>
                    {access(row)}
                  </div>
                )}
              />
            ) : (
              <p className="p-5">No organizations yet.</p>
            )
          }
        </QueryState>
      </section>
    </>
  );
}
