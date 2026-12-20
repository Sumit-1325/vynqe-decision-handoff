import { roleNames, type User } from '@/api/auth.api';
import { logout } from '@/api/session';
import { Button } from '@/components/ui/button';

export function Profile({ user }: { user: User }) {
  const fields = {
    Name: user.name,
    Email: user.email,
    Role: roleNames[user.role],
    Workspace: user.organization_name ?? 'Platform',
  };
  return (
    <>
      <div>
        <h1>My profile</h1>
        <p className="mt-2 text-muted-foreground">Your account and workspace access.</p>
      </div>
      <section className="surface p-6">
        <dl className="space-y-6">
          {Object.entries(fields).map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-bold">{value}</dd>
            </div>
          ))}
        </dl>
        <Button className="mt-4" variant="link" onClick={logout}>
          Sign out
        </Button>
      </section>
    </>
  );
}
