import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { Client, escapeIdentifier, escapeLiteral } from 'pg';
import { z } from 'zod';

const identifier = z.string().regex(/^[a-z_][a-z0-9_]{0,62}$/);

const databaseSettings = z.object({
  POSTGRES_DB: identifier,
  POSTGRES_HOST_PORT: z.coerce.number().int().positive().max(65535),
  POSTGRES_USER: identifier,
  POSTGRES_PASSWORD: z.string().min(1),
  MOCK_DB_PASSWORD: z.string().min(32),
  APP_DB_USER: identifier,
  APP_DB_PASSWORD: z.string().min(1),
});

export function localSettings() {
  const env = parseEnv(readFileSync('.env', 'utf8'));
  const settings = databaseSettings.safeParse(env);

  if (!settings.success) {
    throw new Error('Check the database settings in backend/.env');
  }

  return settings.data;
}

export function connections(database = localSettings().POSTGRES_DB) {
  const settings = localSettings();
  const url = new URL('postgresql://127.0.0.1');

  url.port = String(settings.POSTGRES_HOST_PORT);
  url.pathname = identifier.parse(database);
  url.username = settings.POSTGRES_USER;
  url.password = settings.POSTGRES_PASSWORD;

  const owner = url.href;

  url.username = settings.APP_DB_USER;
  url.password = settings.APP_DB_PASSWORD;

  const runtime = url.href;
  url.username = 'vynqe_mock';
  url.password = settings.MOCK_DB_PASSWORD;

  return { owner, runtime, mock: url.href, role: settings.APP_DB_USER };
}

export async function migrate(database: string) {
  const { owner, role } = connections(database);

  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, MIGRATION_URL: owner },
    stdio: 'inherit',
  });

  // The login is created by the container, and can vary between installations.
  const client = new Client({ connectionString: owner });
  const runtime = escapeIdentifier(role);

  await client.connect();

  try {
    const { rowCount } = await client.query(
      'SELECT 1 FROM pg_roles WHERE rolname = $1 AND NOT rolsuper AND NOT rolbypassrls',
      [role],
    );

    if (!rowCount) {
      throw new Error('Expected a restricted application login');
    }

    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(817420)');
    const mock = await client.query("SELECT 1 FROM pg_roles WHERE rolname='vynqe_mock'");
    if (!mock.rowCount) {
      const password = escapeLiteral(localSettings().MOCK_DB_PASSWORD);
      await client.query(
        `CREATE ROLE vynqe_mock LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD ${password}`,
      );
    }

    await client.query(`
      GRANT USAGE ON SCHEMA mock TO vynqe_mock;
      GRANT SELECT,INSERT ON mock.mock_receipts TO vynqe_mock;

      GRANT USAGE ON SCHEMA public TO ${runtime};
      REVOKE SELECT ON organizations FROM ${runtime};
      GRANT SELECT (id, name, slug, status, created_at) ON organizations TO ${runtime};
      GRANT EXECUTE ON FUNCTION public.ingestion_organization(text) TO ${runtime};
      REVOKE SELECT ON users, sessions FROM ${runtime};
      GRANT SELECT (id, name, email, role, active, organization_id, created_at) ON users TO ${runtime};
      GRANT EXECUTE ON FUNCTION public.login_account(text), public.session_identity(uuid),
        public.begin_session(uuid, text, text, integer), public.exchange_session(text, text)
        TO ${runtime};
      GRANT EXECUTE ON FUNCTION public.lease_dispatches() TO ${runtime};
      GRANT EXECUTE ON FUNCTION public.platform_organizations(uuid),
        public.provision_organization(uuid,uuid,text,text,text,text,text,text),
        public.set_organization_status(uuid,uuid,uuid,public."OrganizationStatus"),
        public.add_member(uuid,uuid,text,text,text,public."Role"),
        public.edit_member(uuid,uuid,uuid,public."Role",boolean),
        public.publish_destination(uuid,uuid,text,integer) TO ${runtime};
      GRANT EXECUTE ON FUNCTION public.platform_counts(uuid) TO ${runtime};
      GRANT SELECT (id, organization_id, email, role, expires_at, accepted_at, revoked_at)
        ON invitations TO ${runtime};
      GRANT EXECUTE ON FUNCTION public.register_workspace(uuid,text,text,text,text,text),
        public.issue_invitation(uuid,uuid,text,public."Role",text),
        public.change_invitation(uuid,uuid,uuid,text),
        public.accept_invitation(uuid,text,text,text) TO ${runtime};
      GRANT SELECT ON webhook_configs TO ${runtime};
      GRANT SELECT, INSERT ON decisions, actions, outbox, attempts, audit_events TO ${runtime};

      GRANT UPDATE (review_status, reviewed_at, reviewer_id, rejection_reason, comment)
        ON decisions TO ${runtime};
      GRANT UPDATE (status, cycle, next_run_at, lease_until, claim_token, receipt_id)
        ON actions TO ${runtime};
      GRANT UPDATE (available_at, lease_until, published_at) ON outbox TO ${runtime};
      GRANT UPDATE (finished_at, http_status, outcome, error_class, next_retry_at)
        ON attempts TO ${runtime};

      COMMIT;
    `);
  } finally {
    await client.end();
  }
}
