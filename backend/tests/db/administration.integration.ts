import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { environmentSchemas } from '../../src/config/env.schema.js';
import { createLogger } from '../../src/logging/logger.js';
import { apiRoutes } from '../../src/routes/api.routes.js';
import { leaseDispatches } from '../../src/db/leases.js';
import { useTestDatabase } from './test-database.js';

const { database, setup, credentials, runtime } = useTestDatabase(8);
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
const app = createApp(
  'api',
  async () => ({ postgres: true, redis: true }),
  createLogger('test', 'silent'),
  apiRoutes(database, settings),
);
const endpoint = '/api/v1';
const password = credentials.DEMO_PASSWORD;
const get = (token: string, path: string) =>
  request(app)
    .get(endpoint + path)
    .auth(token, { type: 'bearer' });
function write(
  token: string,
  path: string,
  body: object,
  method: 'post' | 'put' | 'patch' = 'post',
) {
  const operation = request(app)[method](endpoint + path);
  return operation.auth(token, { type: 'bearer' }).send(body);
}
const login = (email: string) =>
  request(app)
    .post(endpoint + '/auth/login')
    .set('Origin', origin)
    .send({ email, password });
async function signIn(email: string): Promise<string> {
  return (await login(email).expect(200)).body.access_token;
}
let platform: string, admin: string, manager: string, viewer: string;
beforeAll(async () => {
  [platform, admin, manager, viewer] = await Promise.all([
    signIn('platform@vynqe.test'),
    signIn('admin@alpha.test'),
    signIn('manager@alpha.test'),
    signIn('viewer@alpha.test'),
  ]);
});

it('checks role permissions before parsing management requests', async () => {
  for (const token of [manager, viewer, platform]) {
    for (const path of ['/users', '/webhook']) {
      await get(token, path).expect(403);
      await write(token, path, {}, path === '/users' ? 'post' : 'put').expect(403);
    }
    await write(token, '/users/' + randomUUID(), {}, 'patch').expect(403);
  }
  for (const token of [admin, manager, viewer]) {
    await get(token, '/organizations').expect(403);
    await write(token, '/organizations', {}).expect(403);
    await write(token, '/organizations/' + randomUUID(), {}, 'patch').expect(403);
  }
});

it('provisions the first administrator and rolls back duplicate email or slug', async () => {
  const input = {
    name: 'Gamma',
    slug: 'Gamma',
    admin: { name: 'Sam', email: ' Sam@Gamma.test ', password },
  };
  const { body } = await write(platform, '/organizations', input).expect(201);
  await write(platform, '/organizations', { ...input, slug: 'gamma-other' }).expect(409);
  await write(platform, '/organizations', {
    ...input,
    admin: { ...input.admin, email: 'new@gamma.test' },
  }).expect(409);
  const directory = await get(platform, '/organizations').expect(200);
  expect(directory.text).not.toMatch(/gamma-other|password|ingestion|@gamma/i);
  expect(directory.body.items).toContainEqual(
    expect.objectContaining({ id: body.id, slug: 'gamma' }),
  );

  const sam = await signIn('sam@gamma.test');
  expect((await get(sam, '/users').expect(200)).body.items).toHaveLength(1);
  expect((await get(sam, '/webhook').expect(200)).body).toMatchObject({
    alias: 'test',
    version: 1,
  });
  const target = '/organizations/' + body.id;
  await write(platform, target, { status: 'SUSPENDED' }, 'patch').expect(200);
  await get(sam, '/me').expect(401);
  await login('sam@gamma.test').expect(401);
  await write(platform, target, { status: 'ACTIVE' }, 'patch').expect(200);
  await get(sam, '/me').expect(401);
  await signIn('sam@gamma.test');
  const events = await setup.query(
    'SELECT event FROM platform_events WHERE resource_id=$1 ORDER BY occurred_at',
    [body.id],
  );
  expect(events.rows.map((r) => r.event)).toEqual([
    'ORGANIZATION_CREATED',
    'ORGANIZATION_SUSPENDED',
    'ORGANIZATION_RESTORED',
  ]);
});

it('rejects foreign members and platform grants and invalidates changed accounts', async () => {
  const input = { name: 'Tara', email: 'TARA@alpha.test', password, membership_role: 'VIEWER' };
  const { body } = await write(admin, '/users', input).expect(201);
  const path = '/users/' + body.id;
  await write(admin, '/users', { ...input, email: ' tara@alpha.test ' }).expect(409);
  await write(admin, path, { membership_role: 'SUPER_ADMIN' }, 'patch').expect(422);
  await write(admin, path, { role: 'SUPER_ADMIN' }, 'patch').expect(403);
  const foreign = await setup.query("SELECT id FROM users WHERE email='manager@beta.test'");
  await write(admin, '/users/' + foreign.rows[0].id, { active: false }, 'patch').expect(404);
  const list = await get(admin, '/users').expect(200);
  expect(list.text).not.toMatch(/beta.test|password_hash|SUPER_ADMIN/);
  const old = await signIn('tara@alpha.test');
  await write(admin, path, { membership_role: 'MANAGER' }, 'patch').expect(200);
  await get(old, '/me').expect(401);
  const current = await signIn('tara@alpha.test');
  await write(admin, path, { active: false }, 'patch').expect(200);
  await get(current, '/me').expect(401);
  await login('tara@alpha.test').expect(401);
  await write(admin, path, { active: true }, 'patch').expect(200);
  await get(current, '/me').expect(401);
  const audit = await get(admin, '/audit?event=USER_UPDATED').expect(200);
  expect(audit.body.items).toHaveLength(3);
  expect(audit.text).not.toContain(password);
});

it('prevents concurrent demotions from removing every administrator', async () => {
  const first = { name: 'First', email: 'first@race.test', password };
  await write(platform, '/organizations', { name: 'Race', slug: 'race', admin: first }).expect(201);
  const one = await signIn(first.email);
  const firstId = (await get(one, '/me')).body.id;
  await write(one, '/users', {
    ...first,
    email: 'second@race.test',
    membership_role: 'ORG_ADMIN',
  }).expect(201);
  const two = await signIn('second@race.test');
  const secondId = (await get(two, '/me')).body.id;
  const results = await Promise.all([
    write(one, '/users/' + firstId, { active: false }, 'patch'),
    write(two, '/users/' + secondId, { membership_role: 'MANAGER' }, 'patch'),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const { rowCount } = await setup.query(
    "SELECT id FROM users WHERE email LIKE '%@race.test' AND active AND role='ORG_ADMIN'",
  );
  expect(rowCount).toBe(1);
});

it('pins approved actions and pauses work while a tenant is suspended', async () => {
  const submit = () =>
    request(app)
      .post(endpoint + '/decisions')
      .set('X-API-Key', credentials.ALPHA_API_KEY)
      .send({
        customer_ref: 'C1001',
        decision: 'nudge',
        reason_codes: ['TEST'],
        recommended_action: 'SEND',
      });
  const created = await submit().expect(201);
  const approval = await write(
    manager,
    '/decisions/' + created.body.decision_id + '/approve',
    {},
  ).expect(202);
  const id = approval.body.action_id;
  const publish = (alias: string) => write(admin, '/webhook', { alias, version: 1 }, 'put');
  await publish('http://127.0.0.1').expect(422);
  await publish('unknown').expect(422);
  await publish('test').expect(200, { version: 2 });
  await publish('test').expect(409);
  const config = await get(admin, '/webhook').expect(200);
  expect(config.text).not.toMatch(/secret|credential|http:/i);
  expect(config.body.version).toBe(2);
  await setup.query("UPDATE actions SET status='HANDOFF_FAILED' WHERE id=$1", [id]);
  await write(manager, '/actions/' + id + '/retry', {}).expect(202);
  const action = await setup.query(
    'SELECT destination_version,organization_id FROM actions WHERE id=$1',
    [id],
  );
  expect(action.rows[0].destination_version).toBe(1);
  const target = '/organizations/' + action.rows[0].organization_id;
  await write(platform, target, { status: 'SUSPENDED' }, 'patch').expect(200);
  await submit().expect(401);
  expect(await leaseDispatches(database)).toHaveLength(0);
  await write(platform, target, { status: 'ACTIVE' }, 'patch').expect(200);
  expect(await leaseDispatches(database)).toContainEqual(
    expect.objectContaining({ actionId: id, cycle: 2 }),
  );
  await get(admin, '/users').expect(401);
});
