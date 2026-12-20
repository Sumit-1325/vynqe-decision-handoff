import { randomUUID, randomBytes } from 'node:crypto';
import { verify } from 'argon2';
import request from 'supertest';
import { expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { environmentSchemas } from '../../src/config/env.schema.js';
import { withTenant } from '../../src/db/tenant.js';
import { createLogger } from '../../src/logging/logger.js';
import { apiRoutes } from '../../src/routes/api.routes.js';
import { refreshHash } from '../../src/services/token.service.js';
import { useTestDatabase } from './test-database.js';

const { database, setup, credentials, runtime } = useTestDatabase(6);
const origin = 'http://localhost:8080';
const settings = environmentSchemas.api.parse({
  DATABASE_URL: runtime,
  REDIS_URL: 'redis://localhost',
  APP_ORIGIN: origin,
  MOCK_ALIAS: 'test',
  JWT_SECRET: randomBytes(32).toString('hex'),
  JWT_ISSUER: 'test',
  JWT_AUDIENCE: 'browser',
  LOGIN_LIMIT: 100,
});
let logs = '';
const app = createApp(
  'api',
  async () => ({ postgres: true, redis: true }),
  createLogger('test', 'info', {
    write(chunk) {
      logs += chunk;
    },
  }),
  apiRoutes(database, settings),
);
const api = request(app);
const base = '/api/v1';
const invites = base + '/invitations';
const password = credentials.DEMO_PASSWORD;
const person = { name: 'Alex', password, confirm_password: password };
const input = { ...person, organization_name: ' Alpha Retail ', email: ' New@Example.test ' };

const signup = (body: object) =>
  api
    .post(base + '/auth/signup')
    .set('Origin', origin)
    .send(body);
const accept = (token: string, extra: object = {}) =>
  api
    .post(invites + '/accept')
    .set('Origin', origin)
    .send({ ...person, token, ...extra });
const get = (token: string, path: string) => api.get(base + path).auth(token, { type: 'bearer' });
const invite = (token: string, email: string, membership_role = 'MANAGER', extra: object = {}) =>
  api
    .post(invites)
    .auth(token, { type: 'bearer' })
    .send({ email, membership_role, ...extra });
const change = (token: string, id: string, resend = false) =>
  api[resend ? 'post' : 'delete'](invites + '/' + id + (resend ? '/resend' : ''))
    .auth(token, { type: 'bearer' })
    .send({});
const tokenOf = (response: request.Response) => new URL(response.body.invitation_url).hash.slice(1);
async function login(email: string) {
  const response = await api
    .post(base + '/auth/login')
    .set('Origin', origin)
    .send({ email, password })
    .expect(200);
  return response.body.access_token as string;
}

it('provisions a separate empty tenant even for an identical organization name', async () => {
  const { body, headers } = await signup(input).expect(201);
  const org = body.user.organization_id;
  expect(body.user).toMatchObject({
    email: 'new@example.test',
    role: 'ORG_ADMIN',
    organization_name: 'Alpha Retail',
  });
  expect(headers['set-cookie']).toBeTruthy();
  expect(body.user).not.toHaveProperty('password_hash');
  const result = await setup.query(
    'SELECT id,organization_id,password_hash FROM users WHERE organization_id=$1',
    [org],
  );
  expect(result.rowCount).toBe(1);
  expect(result.rows[0].id).toBe(body.user.id);
  expect(result.rows[0].password_hash.startsWith('$argon2id$')).toBe(true);
  expect(await verify(result.rows[0].password_hash, password)).toBe(true);
  const access = await login('new@example.test');
  expect((await get(access, '/me').expect(200)).body.organization_id).toBe(org);
  expect((await get(access, '/webhook').expect(200)).body).toMatchObject({
    alias: 'test',
    version: 1,
  });
  const platform = await login('platform@vynqe.test');
  const directory = (await get(platform, '/organizations').expect(200)).body.items;
  expect(directory).toContainEqual(expect.objectContaining({ id: org, name: 'Alpha Retail' }));
  const alpha = await login('admin@alpha.test');
  expect((await get(alpha, '/me')).body.organization_id).not.toBe(org);
  const item = await api
    .post(base + '/decisions')
    .set('X-API-Key', credentials.ALPHA_API_KEY)
    .send({
      customer_ref: 'A1',
      decision: 'nudge',
      reason_codes: ['TEST'],
      recommended_action: 'SEND',
    })
    .expect(201);
  await get(access, '/decisions/' + item.body.decision_id).expect(404);
  expect((await get(access, '/dashboard').expect(200)).body).toMatchObject({
    pending: 0,
    approved: 0,
    rejected: 0,
    failed: 0,
  });
  expect((await get(alpha, '/dashboard').expect(200)).body.pending).toBe(1);
  expect(
    (
      await setup.query(
        "SELECT id FROM audit_events WHERE organization_id=$1 AND event='ORGANIZATION_CREATED'",
        [org],
      )
    ).rowCount,
  ).toBe(1);
  await signup({ ...input, email: 'new@example.test' }).expect(409);
  expect(logs.includes(password)).toBe(false);
}, 30000);

it.each([
  ['invalid email', { email: 'bad' }, 422],
  ['missing fields', { name: undefined }, 422],
  ['empty organization', { organization_name: ' ' }, 422],
  ['weak password', { password: '1234567', confirm_password: '1234567' }, 422],
  ['mismatch', { confirm_password: 'different' }, 422],
  ['role escalation', { role: 'SUPER_ADMIN' }, 403],
  ['tenant override', { organization_id: randomUUID() }, 403],
  ['membership role', { membership_role: 'ORG_ADMIN' }, 422],
] as [string, object, number][])('rejects %s', async (_case, fields, status) => {
  await signup({ ...input, ...fields }).expect(status);
});

it('accepts an eight-character password on signup and invitation acceptance', async () => {
  const secret = randomBytes(4).toString('hex');
  const fields = { password: secret, confirm_password: secret };
  const owner = await signup({ ...input, ...fields, email: 'eight@example.test' }).expect(201);
  const invitation = await invite(owner.body.access_token, 'eight-member@example.test').expect(201);
  await accept(tokenOf(invitation), fields).expect(201);
});

it('rolls back all signup writes if the final audit insert fails', async () => {
  await setup.query(
    "ALTER TABLE audit_events ADD CONSTRAINT simulate_failure CHECK (event <> 'ORGANIZATION_CREATED') NOT VALID",
  );
  try {
    await signup({
      ...input,
      email: 'rollback@example.test',
      organization_name: 'Rollback',
    }).expect(500);
    expect((await setup.query("SELECT id FROM organizations WHERE name='Rollback'")).rowCount).toBe(
      0,
    );
    expect(
      (await setup.query("SELECT id FROM users WHERE email='rollback@example.test'")).rowCount,
    ).toBe(0);
  } finally {
    await setup.query('ALTER TABLE audit_events DROP CONSTRAINT simulate_failure');
  }
});

it('allows one winner for concurrent signups and prevents orphan tenants', async () => {
  const data = { ...input, email: 'race@example.test', organization_name: 'Race' };
  const responses = await Promise.all([signup(data), signup(data)]);
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
  expect((await setup.query("SELECT id FROM organizations WHERE name='Race'")).rowCount).toBe(1);
  expect((await setup.query("SELECT id FROM users WHERE email='race@example.test'")).rowCount).toBe(
    1,
  );
});

it('enforces admin access, RLS and invitation ownership', async () => {
  for (const email of ['manager@alpha.test', 'viewer@alpha.test', 'platform@vynqe.test']) {
    const token = await login(email);
    await invite(token, 'denied@example.test').expect(403);
    await get(token, '/invitations').expect(403);
    await change(token, randomUUID(), true).expect(403);
    await change(token, randomUUID()).expect(403);
  }
  const admin = await login('admin@alpha.test');
  const other = (await signup({ ...input, email: 'other@example.test' }).expect(201)).body;
  await invite(admin, 'denied@example.test', 'ORG_ADMIN').expect(422);
  await invite(admin, 'denied@example.test', 'VIEWER', {
    organization_id: other.user.organization_id,
  }).expect(403);
  const issued = await invite(admin, 'secure@example.test').expect(201);
  const id = issued.body.id;
  const secret = tokenOf(issued);
  const listed = await get(admin, '/invitations').expect(200);
  expect(listed.body.items).toContainEqual(expect.objectContaining({ id }));
  expect(listed.text.includes(secret) || logs.includes(secret)).toBe(false);
  expect(
    (await setup.query('SELECT token_hash FROM invitations WHERE id=$1', [id])).rows[0]
      .token_hash === refreshHash(secret),
  ).toBe(true);
  const foreign = other.access_token;
  expect((await get(foreign, '/invitations')).body.items).toHaveLength(0);
  await change(foreign, id, true).expect(404);
  await change(foreign, id).expect(404);
  const rows = await withTenant(
    database,
    other.user.organization_id,
    (tx) => tx.$queryRaw`SELECT id FROM invitations`,
  );
  expect(rows).toEqual([]);
  await expect(database.$queryRaw`SELECT token_hash FROM invitations`).rejects.toThrow();
}, 30000);

it('rotates links, rejects overrides and atomically accepts exactly one manager', async () => {
  const admin = await login('admin@alpha.test');
  const email = 'invited@example.test';
  const first = await invite(admin, email).expect(201);
  await invite(admin, email.toUpperCase()).expect(409);
  const replacement = await change(admin, first.body.id, true).expect(200);
  await accept(tokenOf(first)).expect(404);
  const token = tokenOf(replacement);
  await accept(token, { role: 'SUPER_ADMIN' }).expect(403);
  await accept(token, { membership_role: 'ORG_ADMIN' }).expect(422);
  await accept(token, { organization_id: randomUUID() }).expect(403);
  await accept(token, { email: 'another@example.test' }).expect(422);
  await accept(token, { confirm_password: 'wrong' }).expect(422);
  const results = await Promise.all([accept(token), accept(token)]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 404]);
  await accept(token).expect(404);
  await change(admin, first.body.id, true).expect(404);
  const user = (await get(await login(email), '/me')).body;
  expect(user).toMatchObject({
    email,
    role: 'MANAGER',
    organization_id: (await get(admin, '/me')).body.organization_id,
  });
  expect((await setup.query('SELECT id FROM users WHERE email=$1', [email])).rowCount).toBe(1);
  expect(logs.includes(token)).toBe(false);
}, 30000);

it('supports viewers and denies invalid, revoked or expired links', async () => {
  const admin = await login('admin@alpha.test');
  const viewer = await invite(admin, 'view@example.test', 'VIEWER').expect(201);
  await accept(tokenOf(viewer)).expect(201);
  expect((await get(await login('view@example.test'), '/me')).body.role).toBe('VIEWER');
  const pending = await invite(admin, 'revoke@example.test').expect(201);
  await change(admin, pending.body.id).expect(204);
  await accept(tokenOf(pending)).expect(404);
  const expired = await invite(admin, 'expired@example.test').expect(201);
  await setup.query("UPDATE invitations SET expires_at=now()-interval '1 hour' WHERE id=$1", [
    expired.body.id,
  ]);
  await accept(tokenOf(expired)).expect(404);
  await accept(randomBytes(32).toString('base64url')).expect(404);
  await accept('bad').expect(422);
  await invite(admin, 'expired@example.test').expect(201);
}, 30000);
