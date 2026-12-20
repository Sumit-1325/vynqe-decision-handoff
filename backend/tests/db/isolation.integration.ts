import { randomBytes, randomUUID } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { requireIngestionKey } from '../../src/middleware/api-key.js';
import { verify } from 'argon2';
import { beforeAll, describe, expect, it } from 'vitest';

import { seed } from '../../prisma/seed.ts';
import { authenticateIngestionKey, hashIngestionKey } from '../../src/services/ingestion-key.js';
import { withTenant } from '../../src/db/tenant.js';

import { useTestDatabase } from './test-database.js';

const { setup, database, owner, credentials } = useTestDatabase(1);

let alpha: string;
let beta: string;
let manager: string;
let foreignManager: string;

beforeAll(async () => {
  const { rows } = await setup.query(
    `SELECT o.id, u.id AS manager FROM organizations o
     JOIN users u ON u.organization_id = o.id
     WHERE role = 'MANAGER' ORDER BY slug`,
  );

  alpha = rows[0].id;
  beta = rows[1].id;
  manager = rows[0].manager;
  foreignManager = rows[1].manager;
});

function recommendation(organizationId: string) {
  return {
    organizationId,
    customerRef: 'test-customer',
    decision: 'nudge',
    recommendedAction: 'TEST_ONLY',
    reasonCodes: ['TEST'],
  };
}

describe('database boundary', () => {
  it('forces row policies on every tenant table, including isolated receipts', async () => {
    const { rows } = await setup.query(`
      SELECT relname FROM pg_class
      WHERE relnamespace IN ('public'::regnamespace, 'mock'::regnamespace)
        AND relkind = 'r' AND relrowsecurity AND relforcerowsecurity
    `);

    expect(rows.map((row) => row.relname).sort()).toEqual([
      'actions',
      'attempts',
      'audit_events',
      'decisions',
      'invitations',
      'mock_receipts',
      'organizations',
      'outbox',
      'sessions',
      'users',
      'webhook_configs',
    ]);
  });

  it('rejects orphaned actions and cross-tenant outbox rows', async () => {
    await expect(
      withTenant(database, alpha, (tx) =>
        tx.action.create({
          data: {
            organizationId: alpha,
            decisionId: randomUUID(),
            destinationVersion: 1,
            payload: {},
          },
        }),
      ),
    ).rejects.toThrow();

    const decision = await withTenant(database, alpha, (tx) =>
      tx.decision.create({
        data: {
          ...recommendation(alpha),
          reviewStatus: 'APPROVED',
          reviewerId: manager,
          reviewedAt: new Date(),
        },
      }),
    );

    const action = await withTenant(database, alpha, (tx) =>
      tx.action.create({
        data: {
          organizationId: alpha,
          decisionId: decision.id,
          destinationVersion: 1,
          payload: {},
        },
      }),
    );

    await expect(
      withTenant(database, beta, (tx) =>
        tx.outbox.create({
          data: { organizationId: beta, actionId: action.id, cycle: 1 },
        }),
      ),
    ).rejects.toMatchObject({ code: 'P2003' });

    await expect(
      withTenant(database, alpha, (tx) =>
        tx.decision.update({
          where: { id: decision.id },
          data: { reviewStatus: 'REJECTED', rejectionReason: 'POLICY' },
        }),
      ),
    ).rejects.toThrow();
  });

  it('seeds stable identities, restricted keys and hashed credentials twice', async () => {
    const users = await setup.query('SELECT password_hash FROM users');
    const keys = await setup.query(
      'SELECT slug, ingestion_key_hash FROM organizations ORDER BY slug',
    );

    expect(users.rowCount).toBe(5);
    expect(keys.rowCount).toBe(2);
    expect(await verify(users.rows[0].password_hash, credentials.DEMO_PASSWORD)).toBe(true);

    expect(keys.rows).toEqual([
      { slug: 'alpha', ingestion_key_hash: hashIngestionKey(credentials.ALPHA_API_KEY) },
      { slug: 'beta', ingestion_key_hash: hashIngestionKey(credentials.BETA_API_KEY) },
    ]);
  });

  it('authenticates only the matching active tenant without exposing its stored hash', async () => {
    const authenticate = (key?: string) => authenticateIngestionKey(database, key);

    expect(await authenticate(credentials.ALPHA_API_KEY)).toBe(alpha);
    expect(await authenticate(credentials.BETA_API_KEY)).toBe(beta);

    for (const key of [
      undefined,
      '',
      'invalid',
      'x'.repeat(64),
      hashIngestionKey(credentials.ALPHA_API_KEY),
    ]) {
      expect(await authenticate(key)).toBeNull();
    }

    await expect(
      withTenant(
        database,
        alpha,
        (tx) => tx.$queryRaw`SELECT ingestion_key_hash FROM organizations`,
      ),
    ).rejects.toThrow();

    const organization = await withTenant(database, alpha, (tx) =>
      tx.organization.findFirstOrThrow(),
    );
    expect(organization).not.toHaveProperty('ingestionKeyHash');

    await setup.query("UPDATE organizations SET status = 'SUSPENDED' WHERE id = $1", [alpha]);
    try {
      expect(await authenticate(credentials.ALPHA_API_KEY)).toBeNull();
      expect(await authenticate(credentials.BETA_API_KEY)).toBe(beta);
    } finally {
      await setup.query("UPDATE organizations SET status = 'ACTIVE' WHERE id = $1", [alpha]);
    }
  });

  it('does not replace or share tenant credentials during reseeding', async () => {
    await expect(
      seed(owner, { ...credentials, BETA_API_KEY: credentials.ALPHA_API_KEY }),
    ).rejects.toThrow('distinct');

    const replacement = randomBytes(32).toString('hex');
    await seed(owner, { ...credentials, ALPHA_API_KEY: replacement });

    expect(await authenticateIngestionKey(database, replacement)).toBeNull();
    expect(await authenticateIngestionKey(database, credentials.ALPHA_API_KEY)).toBe(alpha);
  });

  it('runs without owner privileges, mock access or platform log access', async () => {
    const roles = await database.$queryRaw`
      SELECT rolsuper, rolbypassrls,
        pg_has_role(current_user, c.relowner, 'MEMBER') AS owns_table,
        has_schema_privilege('mock', 'USAGE') AS mock_access,
        has_table_privilege('platform_events', 'SELECT') AS platform_access
      FROM pg_roles JOIN pg_class c ON c.oid = 'decisions'::regclass
      WHERE rolname = current_user`;

    expect(roles).toEqual([
      {
        rolsuper: false,
        rolbypassrls: false,
        owns_table: false,
        mock_access: false,
        platform_access: false,
      },
    ]);
  });

  it('denies missing context and clears context after commit and rollback on one connection', async () => {
    expect(await database.user.count()).toBe(0);
    await expect(database.decision.create({ data: recommendation(alpha) })).rejects.toThrow();

    for (const [tenant, count] of [
      [alpha, 3],
      [beta, 1],
      [alpha, 3],
    ] as const) {
      await withTenant(database, tenant, async (tx) => {
        expect(await tx.user.count()).toBe(count);
        expect(await tx.organization.findMany({ select: { id: true } })).toEqual([{ id: tenant }]);
      });
      expect(await database.user.count()).toBe(0);
    }

    await expect(
      withTenant(database, alpha, (tx) =>
        tx.decision.create({
          data: recommendation(beta),
        }),
      ),
    ).rejects.toThrow();

    expect(await database.user.count()).toBe(0);
  });

  it('hides the same decision ID from a second organization on reads and writes', async () => {
    const decision = await withTenant(database, alpha, (tx) =>
      tx.decision.create({ data: recommendation(alpha) }),
    );

    await withTenant(database, beta, async (tx) => {
      expect(await tx.decision.findUnique({ where: { id: decision.id } })).toBeNull();
      const changed = await tx.decision.updateMany({
        where: { id: decision.id },
        data: { comment: 'foreign' },
      });
      expect(changed.count).toBe(0);
    });
  });

  it('rejects invalid accounts, sessions and review data at the database layer', async () => {
    await expect(
      setup.query(
        "INSERT INTO users (name,email,password_hash,role) VALUES ('invalid','invalid@test','x','VIEWER')",
      ),
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      setup.query(
        `INSERT INTO sessions (organization_id,user_id,refresh_hash,family_id,expires_at)
       VALUES ($1,$2,'test',gen_random_uuid(),now()+interval '1 hour')`,
        [alpha, foreignManager],
      ),
    ).rejects.toMatchObject({ code: '23503' });

    const rejected = {
      ...recommendation(alpha),
      reviewStatus: 'REJECTED' as const,
      reviewerId: manager,
      reviewedAt: new Date(),
    };

    for (const data of [
      rejected,
      { ...rejected, rejectionReason: 'OTHER' as const, comment: ' \t ' },
      { ...rejected, rejectionReason: 'POLICY' as const, reviewerId: foreignManager },
      { ...recommendation(alpha), reasonCodes: [' '] },
    ]) {
      await expect(
        withTenant(database, alpha, (tx) => tx.decision.create({ data })),
      ).rejects.toThrow();
    }

    const valid = await withTenant(database, alpha, (tx) =>
      tx.decision.create({
        data: { ...rejected, rejectionReason: 'OTHER', comment: 'Test reason' },
      }),
    );

    await expect(
      withTenant(database, alpha, (tx) =>
        tx.action.create({
          data: { organizationId: alpha, decisionId: valid.id, destinationVersion: 1, payload: {} },
        }),
      ),
    ).rejects.toThrow();
  });

  it('enforces one action, publication, attempt and receipt per logical key', async () => {
    const approved = () =>
      withTenant(database, alpha, (tx) =>
        tx.decision.create({
          data: {
            ...recommendation(alpha),
            reviewStatus: 'APPROVED',
            reviewerId: manager,
            reviewedAt: new Date(),
          },
        }),
      );

    const decision = await approved();
    const second = await approved();
    const actionData = {
      organizationId: alpha,
      decisionId: decision.id,
      destinationVersion: 1,
      payload: {},
    };
    const action = await withTenant(database, alpha, (tx) =>
      tx.action.create({ data: actionData }),
    );

    for (const data of [
      actionData,
      { ...actionData, decisionId: second.id, trackingId: action.trackingId },
    ]) {
      await expect(
        withTenant(database, alpha, (tx) => tx.action.create({ data })),
      ).rejects.toMatchObject({ code: 'P2002' });
    }

    const cycle = { organizationId: alpha, actionId: action.id, cycle: 1 };
    const publish = () => withTenant(database, alpha, (tx) => tx.outbox.create({ data: cycle }));
    const attempt = () =>
      withTenant(database, alpha, (tx) => tx.attempt.create({ data: { ...cycle, attemptNo: 1 } }));

    await expect(attempt()).rejects.toMatchObject({ code: 'P2003' });
    await publish();
    await expect(publish()).rejects.toMatchObject({ code: 'P2002' });
    await attempt();
    await expect(attempt()).rejects.toMatchObject({ code: 'P2002' });

    const receipt = () =>
      setup.query(
        `INSERT INTO mock.mock_receipts (organization_id,action_id,payload_digest,acknowledgement)
       VALUES ($1,$2,'digest','{}')`,
        [alpha, action.id],
      );

    await receipt();
    await expect(receipt()).rejects.toMatchObject({ code: '23505' });
  });
});

describe('ingestion route', () => {
  const app = express();
  app.use(express.json());
  app.post('/decisions', requireIngestionKey(database), (_req, res) => {
    res.json({ tenant: res.locals.organizationId });
  });

  const submit = () => request(app).post('/decisions');
  const alphaRequest = () => submit().set('X-API-Key', credentials.ALPHA_API_KEY);

  it('accepts only the active organization bound to the key', async () => {
    await submit().expect(401);
    await submit().set('X-API-Key', 'x'.repeat(40)).expect(401);
    await submit().set('Authorization', 'Bearer human').expect(401);
    await alphaRequest().expect(200, { tenant: alpha });
    await alphaRequest().send({ organizationId: beta }).expect(403);
    await alphaRequest().set('Authorization', 'Bearer human').expect(403);

    await setup.query("UPDATE organizations SET status = 'SUSPENDED' WHERE id = $1", [alpha]);
    try {
      await alphaRequest().expect(401);
      await submit().set('X-API-Key', credentials.BETA_API_KEY).expect(200, { tenant: beta });
    } finally {
      await setup.query("UPDATE organizations SET status = 'ACTIVE' WHERE id = $1", [alpha]);
    }
  });
});
