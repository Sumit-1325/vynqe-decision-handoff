import { Invitations } from './Invitations';
import { useQuery } from '@tanstack/react-query';
import { roleNames, type User } from '@/api/auth.api';
import { addMember, editMember, listMembers, membershipRoles, type Member } from '@/api/users.api';
import { QueryState } from '@/components/shared/Content';
import { DataTable, type Column } from '@/components/shared/Records';
import { Select } from '@/components/ui/fields';
import { workspaceKey } from '../decisions/queries';
import { AccountFields, account } from './AccountFields';
import { AdminDialog } from './AdminDialog';

function RoleField({ role = 'VIEWER' }: { role?: Member['role'] }) {
  return (
    <label className="grid gap-1">
      Role
      <Select name="membership_role" defaultValue={role}>
        {membershipRoles.map((value) => (
          <option key={value} value={value}>
            {roleNames[value]}
          </option>
        ))}
      </Select>
    </label>
  );
}

const selectedRole = (form: FormData) => form.get('membership_role') as Member['role'];

export function UsersPage({ user }: { user: User }) {
  const query = useQuery({
    queryKey: [...workspaceKey(user), 'users'],
    queryFn: ({ signal }) => listMembers(signal),
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  });

  function edit(row: Member) {
    return (
      <AdminDialog
        user={user}
        variant="outline"
        trigger="Edit access"
        title={'Edit access for ' + row.name}
        description={
          'Changing permissions or disabling access signs this user out.' +
          (user.id === row.id ? ' This is your account.' : '')
        }
        confirm="Save access"
        conflict="Keep at least one active organization administrator."
        save={(form) => {
          const role = selectedRole(form);
          const active = form.get('active') === 'yes';
          if (role === row.role && active === row.active) return;
          return editMember(row.id, {
            ...(role !== row.role ? { membership_role: role } : {}),
            ...(active !== row.active ? { active } : {}),
          });
        }}
      >
        <RoleField role={row.role} />
        <label className="grid gap-1">
          Access
          <Select name="active" defaultValue={row.active ? 'yes' : 'no'}>
            <option value="yes">Active</option>
            <option value="no">Disabled</option>
          </Select>
        </label>
      </AdminDialog>
    );
  }

  const columns: Column<Member>[] = [
    { label: 'Name', render: (r) => <strong>{r.name}</strong> },
    { label: 'Email', render: (r) => r.email },
    { label: 'Role', render: (r) => roleNames[r.role] },
    { label: 'Access', render: (r) => (r.active ? 'Active' : 'Disabled') },
    { label: 'Manage', render: edit },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Users</h1>
        <AdminDialog
          user={user}
          trigger="Add user"
          title="Add user"
          description={'Create an account in ' + user.organization_name + '.'}
          confirm="Create account"
          conflict="That email is already in use."
          save={(form) => addMember({ ...account(form), membership_role: selectedRole(form) })}
        >
          <AccountFields />
          <RoleField />
        </AdminDialog>
      </div>
      <section className="surface">
        <QueryState data={query.data} failed={query.isError} retry={query.refetch}>
          {(page) => (
            <DataTable
              name="Users"
              columns={columns}
              rows={page.items}
              card={(row) => (
                <div className="space-y-2">
                  <strong>{row.name}</strong>
                  <p>{row.email}</p>
                  <p>
                    {roleNames[row.role]} · {row.active ? 'Active' : 'Disabled'}
                  </p>
                  {edit(row)}
                </div>
              )}
            />
          )}
        </QueryState>
      </section>
      <Invitations user={user} />
    </>
  );
}
