import { randomBytes } from 'node:crypto';

import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { PERMISSIONS } from '../../src/constants/permissions.js';
import { withTenant } from '../../src/db/tenant.js';
import { requireSession } from '../../src/middleware/auth.js';
import { authorize } from '../../src/middleware/authorize.js';
import { createApp } from '../../src/app.js';
import { environmentSchemas } from '../../src/config/env.schema.js';
import { createLogger } from '../../src/logging/logger.js';
import { authRepository } from '../../src/repositories/auth.repository.js';
import { authRoutes } from '../../src/routes/auth.routes.js';
import { authService } from '../../src/services/auth.service.js';
import { useTestDatabase } from './test-database.js';

const { runtime, setup, database, credentials } = useTestDatabase(5);
const origin = 'https://workspace.example.test';
const email = 'manager@alpha.test';
const password = credentials.DEMO_PASSWORD;

function application(limit = 100, appOrigin = origin) {
  const settings = environmentSchemas.api.parse({
    DATABASE_URL: runtime,
    REDIS_URL: 'redis://localhost',
    APP_ORIGIN: appOrigin,
    MOCK_ALIAS: 'test',
    JWT_SECRET: randomBytes(32).toString('hex'),
    JWT_ISSUER: 'test',
    JWT_AUDIENCE: 'browser',
    LOGIN_LIMIT: limit,
  });

  const auth = authService(authRepository(database), settings);

  const router = authRoutes(auth, settings);
  const authenticate = requireSession(auth);

  // Test-only probes exercise real sessions and RLS before domain routes ship.
  router.get('/probe/:id', authenticate, authorize(PERMISSIONS.DECISION_READ), async (req, res) => {
    const id = z.uuid().parse(req.params.id);

    const decision = await withTenant(database, res.locals.organizationId, (tx) =>
      tx.decision.findUnique({ where: { id }, select: { id: true } }),
    );

    if (!decision) return res.sendStatus(404);
    res.json(decision);
  });

  router.post('/approve', authenticate, authorize(PERMISSIONS.DECISION_APPROVE), (_req, res) => {
    res.sendStatus(204);
  });

  return createApp(
    'api',
    async () => ({ postgres: true, redis: true }),
    createLogger('test', 'silent'),
    router,
  );
}

const app = application();
const post = (action: string) =>
  request(app)
    .post('/api/v1/auth/' + action)
    .set('Origin', origin);
const me = (token: string) => request(app).get('/api/v1/me').auth(token, { type: 'bearer' });
const refresh = (cookie: string) => post('refresh').set('Cookie', cookie);
const cookieOf = (res: request.Response) => String(res.headers['set-cookie']).split(';')[0]!;

async function login(address = email) {
  return post('login').send({ email: address, password }).expect(200);
}

describe('authentication lifecycle', () => {
  it('normalizes email, issues a secure cookie and exposes only public identity', async () => {
    const res = await login('  MANAGER@ALPHA.TEST  ');
    const header = String(res.headers['set-cookie']);

    for (const attribute of [
      '__Host-vynqe-refresh=',
      'Secure',
      'HttpOnly',
      'SameSite=Strict',
      'Path=/',
    ]) {
      expect(header).toContain(attribute);
    }

    expect(res.headers['cache-control']).toBe('no-store');
    expect(Object.keys(res.body).sort()).toEqual(['access_token', 'user']);
    expect(res.body.user).toMatchObject({
      email,
      role: 'MANAGER',
      organization_name: 'Alpha Retail',
    });
    expect(res.text).not.toMatch(/password|refresh_hash/);

    const stored = await setup.query('SELECT refresh_hash FROM sessions');
    expect(stored.rows[0].refresh_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(header).not.toContain(stored.rows[0].refresh_hash);

    await me(res.body.access_token).expect(200, res.body.user);
    await request(app).get('/api/v1/me').expect(401);
    await me(res.body.access_token + 'x').expect(401);
  });

  it('supports the platform identity without a tenant', async () => {
    const session = await login('platform@vynqe.test');
    expect(session.body.user).toMatchObject({ organization_id: null, role: 'SUPER_ADMIN' });
    await me(session.body.access_token).expect(200);
  });

  it('uses generic errors and rejects identity overrides', async () => {
    const wrong = await post('login').send({ email, password: 'wrong' }).expect(401);
    const unknown = await post('login')
      .send({ email: 'unknown@example.test', password })
      .expect(401);
    expect(unknown.body.message).toEqual(wrong.body.message);
    await post('login').send({ email, password, role: 'SUPER_ADMIN' }).expect(422);
    await post('login').send({ email, password, organization_id: 'other' }).expect(422);
  });

  it('rate limits failed logins', async () => {
    const limited = application(2);
    for (const status of [401, 401, 429]) {
      await request(limited)
        .post('/api/v1/auth/login')
        .set('Origin', origin)
        .send({ email, password: 'wrong' })
        .expect(status);
    }
  });

  it('rejects missing or foreign origins on cookie endpoints', async () => {
    for (const action of ['login', 'refresh', 'logout']) {
      await request(app)
        .post('/api/v1/auth/' + action)
        .expect(403);
      await post(action).set('Origin', 'https://foreign.test').expect(403);
      await post(action).set('Origin', 'http://localhost:5173').expect(403);
    }
    await post('refresh').expect(401);
    await refresh('__Host-vynqe-refresh=invalid').expect(401);
  });

  it('rotates once and revokes only the affected family on reuse', async () => {
    const first = await login();
    const independent = await login();
    const next = await refresh(cookieOf(first)).expect(200);

    expect(cookieOf(next)).not.toBe(cookieOf(first));
    await me(first.body.access_token).expect(401);
    await me(next.body.access_token).expect(200);
    await refresh(cookieOf(first)).expect(401);
    await me(next.body.access_token).expect(401);
    await refresh(cookieOf(next)).expect(401);
    await me(independent.body.access_token).expect(200);
  });

  it('serializes concurrent refreshes and fails closed on replay', async () => {
    const original = cookieOf(await login());
    const before = await setup.query('SELECT count(*)::int AS total FROM sessions');
    const responses = await Promise.all([refresh(original), refresh(original)]);
    const after = await setup.query('SELECT count(*)::int AS total FROM sessions');

    expect(after.rows[0].total).toBe(before.rows[0].total + 1);
    expect(responses.filter((r) => r.status === 200).length).toBeLessThanOrEqual(1);
    expect(responses.some((r) => r.status === 401)).toBe(true);

    for (const res of responses) {
      expect([200, 401]).toContain(res.status);
      if (res.status === 200) await me(res.body.access_token).expect(401);
    }
  });

  it('clears cookies and denies both credentials after logout', async () => {
    const session = await login();
    const out = await post('logout').set('Cookie', cookieOf(session)).expect(204);
    expect(String(out.headers['set-cookie'])).toContain('Expires=Thu, 01 Jan 1970');
    await me(session.body.access_token).expect(401);
    await refresh(cookieOf(session)).expect(401);
    await post('logout').expect(204);
  });

  it('rejects expired sessions even with a valid JWT', async () => {
    const session = await login();
    await setup.query(
      "UPDATE sessions SET created_at=now()-interval '2 hours', expires_at=now()-interval '1 hour'",
    );
    await me(session.body.access_token).expect(401);
    await refresh(cookieOf(session)).expect(401);
  });

  it.each([
    [
      'UPDATE users SET active=false WHERE email=$1',
      'UPDATE users SET active=true WHERE email=$1',
      true,
    ],
    [
      "UPDATE users SET role='VIEWER' WHERE email=$1",
      "UPDATE users SET role='MANAGER' WHERE email=$1",
      false,
    ],
    [
      "UPDATE organizations SET status='SUSPENDED' WHERE id=(SELECT organization_id FROM users WHERE email=$1)",
      "UPDATE organizations SET status='ACTIVE' WHERE id=(SELECT organization_id FROM users WHERE email=$1)",
      true,
    ],
  ] as const)('invalidates sessions on %s', async (change, restore, blocked) => {
    const session = await login();
    await setup.query(change, [email]);
    try {
      await me(session.body.access_token).expect(401);
      if (blocked) await post('login').send({ email, password }).expect(401);
    } finally {
      await setup.query(restore, [email]);
    }
    await refresh(cookieOf(session)).expect(401);
    await me(session.body.access_token).expect(401);
  });
});

describe('route permissions', () => {
  it('limits approval to managers and organization admins', async () => {
    for (const [address, status] of [
      ['viewer@alpha.test', 403],
      ['platform@vynqe.test', 403],
      ['admin@alpha.test', 204],
      [email, 204],
    ] as const) {
      const { body } = await login(address);
      const approve = () =>
        request(app).post('/api/v1/approve').auth(body.access_token, { type: 'bearer' });
      await approve().expect(status);
      await approve().send({ role: 'ORG_ADMIN' }).expect(403);
      expect(body.user.permissions.includes('decision:approve')).toBe(status === 204);
    }
  });

  it('rejects attempts to replace the authenticated identity', async () => {
    const { body } = await login();
    await me(body.access_token).set('X-Tenant-Id', 'beta').expect(403);
    await me(body.access_token).query({ organization_id: 'beta' }).expect(403);
    await me(body.access_token).set('X-API-Key', credentials.ALPHA_API_KEY).expect(403);
    await request(app).get('/api/v1/me').set('X-API-Key', credentials.ALPHA_API_KEY).expect(401);
  });

  it('hides foreign decisions and denies platform access to tenant data', async () => {
    const alpha = await login();
    const org = alpha.body.user.organization_id;
    const decision = await withTenant(database, org, (tx) =>
      tx.decision.create({
        data: {
          organizationId: org,
          customerRef: 'test',
          decision: 'nudge',
          recommendedAction: 'TEST',
          reasonCodes: ['TEST'],
        },
      }),
    );

    const read = (token: string) =>
      request(app)
        .get('/api/v1/probe/' + decision.id)
        .auth(token, { type: 'bearer' });
    await read(alpha.body.access_token).expect(200, { id: decision.id });
    await read((await login('manager@beta.test')).body.access_token).expect(404);
    await read((await login('platform@vynqe.test')).body.access_token).expect(403);
  });
});

it('supports local HTTP login, rotation and logout on the Compose origin', async () => {
  const local = 'http://localhost:8080';
  const browser = application(100, local);
  const submit = (action: string) =>
    request(browser)
      .post('/api/v1/auth/' + action)
      .set('Origin', local);
  await submit('login')
    .set('Origin', 'http://localhost:8081')
    .send({ email, password })
    .expect(403);

  const result = await submit('login').send({ email, password }).expect(200);
  const header = String(result.headers['set-cookie']);
  expect(header).toMatch(/^vynqe-local-refresh=/);
  expect(header).toContain('Path=/api/v1/auth');
  expect(header).toContain('HttpOnly');
  expect(header).toContain('SameSite=Strict');
  expect(header).not.toMatch(/Secure|Domain=/);

  const first = cookieOf(result);
  const rotated = await submit('refresh').set('Cookie', first).expect(200);
  expect(cookieOf(rotated)).not.toBe(first);
  const logout = await submit('logout').set('Cookie', cookieOf(rotated)).expect(204);
  expect(String(logout.headers['set-cookie'])).toContain('Path=/api/v1/auth');
  await submit('refresh').set('Cookie', cookieOf(rotated)).expect(401);
});

it('keeps Vite and Compose refresh cookies independent on localhost', async () => {
  const compose = 'http://localhost:8080';
  const vite = 'http://localhost:5173';
  const local = application(100, compose);
  const submit = (source: string, action: string) =>
    request(local)
      .post('/api/v1/auth/' + action)
      .set('Origin', source);

  const dockerLogin = await submit(compose, 'login').send({ email, password }).expect(200);
  const viteLogin = await submit(vite, 'login').send({ email, password }).expect(200);
  expect(cookieOf(viteLogin)).toMatch(/^vynqe-vite-refresh=/);
  const cookies = [cookieOf(dockerLogin), cookieOf(viteLogin)].join('; ');
  const rotated = await submit(vite, 'refresh').set('Cookie', cookies).expect(200);
  await submit(vite, 'logout').set('Cookie', cookieOf(rotated)).expect(204);
  await submit(vite, 'refresh').set('Cookie', cookieOf(dockerLogin)).expect(401);
  await submit(compose, 'refresh').set('Cookie', cookieOf(dockerLogin)).expect(200);
  await submit('http://localhost:5174', 'refresh').expect(403);
});
