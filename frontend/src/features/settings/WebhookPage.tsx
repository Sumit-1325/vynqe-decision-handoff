import { useQuery } from '@tanstack/react-query';
import type { User } from '@/api/auth.api';
import { getDestination, publishDestination } from '@/api/integrations.api';
import { QueryState } from '@/components/shared/Content';
import { Select } from '@/components/ui/fields';
import { AdminDialog } from '../administration/AdminDialog';
import { received } from '../decisions/format';
import { workspaceKey } from '../decisions/queries';

export function WebhookPage({ user }: { user: User }) {
  const query = useQuery({
    queryKey: [...workspaceKey(user), 'webhook'],
    queryFn: ({ signal }) => getDestination(signal),
    staleTime: 0,
  });

  return (
    <>
      <h1>Webhook settings</h1>
      <section className="surface space-y-4 p-5">
        <QueryState data={query.data} failed={query.isError} retry={query.refetch}>
          {(current) => (
            <>
              <h2>Workflow destination</h2>
              <p>
                Approved recommendations use the version active at approval. Retries keep the
                original version.
              </p>
              <dl className="grid gap-3 rounded-lg bg-accent p-4 sm:grid-cols-3">
                <div>
                  <dt>Destination</dt>
                  <dd className="font-semibold">{current.alias ?? 'Unconfigured'}</dd>
                </div>
                <div>
                  <dt>Version</dt>
                  <dd className="font-semibold">{current.version}</dd>
                </div>
                <div>
                  <dt>Published</dt>
                  <dd className="font-semibold">
                    {current.created_at ? received(current.created_at) : '—'}
                  </dd>
                </div>
              </dl>
              <AdminDialog
                user={user}
                trigger="Publish version"
                title="Publish version"
                description={
                  'Choose the approved destination for version ' +
                  (current.version + 1) +
                  '. This applies to future approvals.'
                }
                confirm="Publish destination"
                conflict="A newer version exists. Close this dialog and review the latest settings."
                save={(form) => publishDestination(String(form.get('alias')), current.version)}
              >
                <label className="grid gap-1">
                  Destination alias
                  <Select name="alias" required defaultValue={current.alias ?? undefined}>
                    {current.allowed_aliases.map((alias) => (
                      <option key={alias} value={alias}>
                        {alias}
                      </option>
                    ))}
                  </Select>
                </label>
              </AdminDialog>
            </>
          )}
        </QueryState>
      </section>
    </>
  );
}
