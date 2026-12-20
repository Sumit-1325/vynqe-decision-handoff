import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.js';
import { environmentSchemas } from '../../src/config/env.schema.js';
import { createDatabase } from '../../src/db/client.js';
import { createLogger } from '../../src/logging/logger.js';
import { apiRoutes } from '../../src/routes/api.routes.js';
import { useTestDatabase } from './test-database.js';

const { database, setup, credentials, runtime } = useTestDatabase(10);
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

function application(db = database) {
  return createApp(
    'api',
    async () => ({ postgres: true, redis: true }),
    createLogger('test', 'silent'),
    apiRoutes(db, settings),
  );
}

const app = application();

it('matches documented health and authentication responses across the published API', async () => {
  const { body } = await request(app).get('/openapi.json').expect(200);
  const paths: Record<string, Record<string, { responses: Record<string, unknown> }>> = body.paths;
  expect(paths).toHaveProperty('/api/v1/decisions');

  for (const [template, operations] of Object.entries(paths)) {
    const url = template.replace('{id}', randomUUID());
    const isPublic = url.startsWith('/health/') || url === '/openapi.json';
    const requiresOrigin = url.startsWith('/api/v1/auth/') || url === '/api/v1/invitations/accept';
    const status = isPublic ? 200 : requiresOrigin ? 403 : 401;

    for (const [method, operation] of Object.entries(operations)) {
      if (
        method !== 'get' &&
        method !== 'post' &&
        method !== 'put' &&
        method !== 'patch' &&
        method !== 'delete'
      ) {
        throw new Error('Unhandled OpenAPI method ' + method);
      }
      const result = await request(app)[method](url);
      expect(result.status, method + ' ' + template).toBe(status);
      expect(operation.responses[status], method + ' ' + template).toBeDefined();
    }
  }
});

const base = '/api/v1/decisions';
const input = {
  customer_ref: 'C1001',
  decision: 'nudge',
  reason_codes: ['ELIGIBLE'],
  recommended_action: 'SEND',
};
const submit = (key = credentials.ALPHA_API_KEY) => request(app).post(base).set('X-API-Key', key);
let manager: string, viewer: string, beta: string, platform: string, admin: string;

async function signIn(email: string) {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .set('Origin', origin)
    .send({ email, password: credentials.DEMO_PASSWORD })
    .expect(200);
  return response.body.access_token as string;
}

beforeAll(async () => {
  [manager, viewer, beta, platform, admin] = await Promise.all([
    signIn('manager@alpha.test'),
    signIn('viewer@alpha.test'),
    signIn('manager@beta.test'),
    signIn('platform@vynqe.test'),
    signIn('admin@alpha.test'),
  ]);
});

async function create(customer_ref = 'C1001'): Promise<string> {
  const response = await submit()
    .send({ ...input, customer_ref })
    .expect(201);
  expect(response.body).toMatchObject({
    status: 'PENDING_APPROVAL',
    contract_version: '1.0',
    created_at: expect.any(String),
  });
  return response.body.decision_id;
}

const get = (path = '', token = manager) =>
  request(app)
    .get(base + path)
    .auth(token, { type: 'bearer' });
const review = (id: string, action = 'approve', token = manager) =>
  request(app)
    .post(base + '/' + id + '/' + action)
    .auth(token, { type: 'bearer' });

async function counts(id: string) {
  const { rows } = await setup.query(
    `
 SELECT (SELECT count(*)::int FROM actions WHERE decision_id=$1) AS actions,
 (SELECT count(*)::int FROM outbox o JOIN actions a ON a.id=o.action_id WHERE a.decision_id=$1) AS jobs,
 (SELECT count(*)::int FROM audit_events WHERE resource_id=$1) AS events`,
    [id],
  );
  return rows[0];
}

describe('decision HTTP boundary', () => {
  it('rejects malformed credentials, identity overrides and invalid fields before writing', async () => {
    await request(app).post(base).send(input).expect(401);
    await request(app).post(base).auth(manager, { type: 'bearer' }).send(input).expect(401);
    await submit()
      .send({ ...input, organization_id: randomUUID() })
      .expect(403);
    await submit().set('Content-Type', 'application/json').send('{').expect(400);
    for (const invalid of [
      { customer_ref: ' ' },
      { decision: '' },
      { reason_codes: [] },
      { reason_codes: ['OK', ' '] },
      { recommended_action: ' ' },
      { approval_required: false },
      { approval_required: 'true' },
      { foo: 1 },
    ]) {
      const response = await submit()
        .send({ ...input, ...invalid })
        .expect(422);
      expect(response.body.fields.length).toBeGreaterThan(0);
      expect(response.body.request_id).toBe(response.headers['x-request-id']);
    }
    expect((await setup.query('SELECT id FROM decisions')).rowCount).toBe(0);
  });

  it('scopes detail, writes, cursor pages and search to the verified tenant', async () => {
    const id = await create('Cursor-1');
    const next = await create('Cursor-2');
    const foreign = await submit(credentials.BETA_API_KEY)
      .send({ ...input, customer_ref: 'Cursor-3' })
      .expect(201);
    const detail = await get('/' + id, viewer).expect(200);
    expect(detail.body).toMatchObject({
      ...input,
      customer_ref: 'Cursor-1',
      approval_required: true,
      action_id: null,
    });
    await get('/' + id, beta).expect(404);
    await get('/' + randomUUID()).expect(404);
    await get('', platform).expect(403);
    await request(app).get(base).expect(401);
    await review(id, 'approve', viewer).send({}).expect(403);
    await review(id, 'reject', viewer).send({ reason: 'POLICY' }).expect(403);
    await review(id, 'approve', beta).send({}).expect(404);
    await review(id).send({ reviewer_id: randomUUID() }).expect(403);
    await review(id).send({ force: true }).expect(422);
    await get().query({ cursor: foreign.body.decision_id }).expect(422);
    for (const query of [
      { limit: 101 },
      { limit: 0 },
      { cursor: 'bad' },
      { review_status: 'bad' },
      { handoff_status: 'bad' },
    ]) {
      await get().query(query).expect(422);
    }
    const page = await get()
      .query({ q: 'cursor-', limit: 1, review_status: 'PENDING_APPROVAL' })
      .expect(200);
    const second = await get()
      .query({ q: 'cursor-', limit: 1, cursor: page.body.next_cursor })
      .expect(200);
    expect([page.body.items[0].decision_id, second.body.items[0].decision_id].sort()).toEqual(
      [id, next].sort(),
    );
    expect(second.body.next_cursor).toBeNull();
    expect(await counts(id)).toEqual({ actions: 0, jobs: 0, events: 1 });
  });

  it('saves a reason and trimmed comment with no dispatch', async () => {
    const id = await create();
    for (const body of [
      {},
      { reason: ' ' },
      { reason: 'UNKNOWN' },
      { reason: 'OTHER', comment: '  ' },
    ]) {
      await review(id, 'reject').send(body).expect(422);
    }
    const result = await review(id, 'reject', admin)
      .send({ reason: 'OTHER', comment: '  contacted  ' })
      .expect(200);
    expect(result.body).toMatchObject({
      status: 'REJECTED',
      rejection_reason: 'OTHER',
      comment: 'contacted',
      reviewed_at: expect.any(String),
      reviewer_id: expect.any(String),
    });
    const conflict = await review(id).send({}).expect(409);
    expect(conflict.body).toMatchObject({ code: 'ALREADY_REVIEWED', status: 'REJECTED' });
    await review(id, 'reject').send({ reason: 'POLICY' }).expect(409);
    expect(await counts(id)).toEqual({ actions: 0, jobs: 0, events: 2 });
  });

  it('returns stable IDs across 20 concurrent approvals and a new API client', async () => {
    const id = await create();
    const responses = await Promise.all(Array.from({ length: 20 }, () => review(id).send({})));
    expect(responses.filter((r) => r.status === 202)).toHaveLength(1);
    expect(responses.filter((r) => r.status === 200)).toHaveLength(19);
    const first = responses[0]!.body;
    expect(first).toMatchObject({
      status: 'APPROVED',
      handoff_status: 'PENDING_DISPATCH',
      tracking_id: expect.any(String),
      action_id: expect.any(String),
    });
    for (const response of responses) expect(response.body).toEqual(first);
    expect(await counts(id)).toEqual({ actions: 1, jobs: 1, events: 2 });
    const { rows } = await setup.query(
      'SELECT payload,destination_version FROM actions WHERE decision_id=$1',
      [id],
    );
    expect(rows[0]).toEqual({
      destination_version: 1,
      payload: {
        action_id: first.action_id,
        tracking_id: first.tracking_id,
        decision_id: id,
        customer_ref: 'C1001',
        recommended_action: 'SEND',
      },
    });
    const filtered = await get().query({ handoff_status: 'PENDING_DISPATCH', q: id }).expect(200);
    expect(filtered.body.items).toEqual([first]);
    const fresh = createDatabase(runtime);
    try {
      await request(application(fresh))
        .post(base + '/' + id + '/approve')
        .auth(manager, { type: 'bearer' })
        .send({})
        .expect(200, first);
    } finally {
      await fresh.$disconnect();
    }
  });

  it('preserves the action after a lost reply and later acceptance', async () => {
    const id = await create();
    await review(id).send({}).expect(202);
    const stored = await get('/' + id).expect(200);
    await setup.query(
      "UPDATE actions SET status='HANDOFF_ACCEPTED',receipt_id='test' WHERE decision_id=$1",
      [id],
    );
    const replay = await review(id, 'approve', admin).send({}).expect(200);
    expect(replay.body).toEqual({
      ...stored.body,
      receipt_id: 'test',
      handoff_status: 'HANDOFF_ACCEPTED',
    });
    expect(await counts(id)).toEqual({ actions: 1, jobs: 1, events: 2 });
  });

  it('commits exactly one competing review', async () => {
    const id = await create();
    const [approve, reject] = await Promise.all([
      review(id).send({}),
      review(id, 'reject', admin).send({ reason: 'POLICY' }),
    ]);
    const won = approve.status === 202;
    expect([approve.status, reject.status]).toEqual(won ? [202, 409] : [409, 200]);
    expect((await get('/' + id)).body.status).toBe(won ? 'APPROVED' : 'REJECTED');
    expect(await counts(id)).toEqual({ actions: Number(won), jobs: Number(won), events: 2 });
  });

  it('rolls back the entire review if the outbox write fails', async () => {
    const id = await create();
    await setup.query('ALTER TABLE outbox ADD CONSTRAINT test_failure CHECK (false) NOT VALID');
    try {
      await review(id).send({}).expect(500);
      expect((await get('/' + id)).body.status).toBe('PENDING_APPROVAL');
      expect(await counts(id)).toEqual({ actions: 0, jobs: 0, events: 1 });
    } finally {
      await setup.query('ALTER TABLE outbox DROP CONSTRAINT test_failure');
    }
    await review(id).send({}).expect(202);
  });

  it('returns 503 on database connection failure', async () => {
    const url = new URL(runtime);
    url.hostname = '127.0.0.1';
    url.port = '1';
    const unavailable = createDatabase(url.href);
    try {
      await request(application(unavailable))
        .post(base)
        .set('X-API-Key', credentials.ALPHA_API_KEY)
        .send(input)
        .expect(503);
    } finally {
      await unavailable.$disconnect();
    }
  });
});

it('separates tenant counts from platform operations', async () => {
  const dashboard = (token: string) =>
    request(app).get('/api/v1/dashboard').auth(token, { type: 'bearer' }).expect(200);
  const before = (await dashboard(viewer)).body;
  const other = (await dashboard(beta)).body;
  const id = await create();
  const pending = (await dashboard(manager)).body;
  expect(pending.pending).toBe(before.pending + 1);
  expect(pending.daily).toHaveLength(7);
  expect(pending.daily.at(-1).count).toBe(before.daily.at(-1).count + 1);
  await review(id).send({}).expect(202);
  const after = (await dashboard(admin)).body;
  expect(after.approved).toBe(before.approved + 1);
  expect(after.pending).toBe(before.pending);
  expect((await dashboard(beta)).body).toEqual(other);
  expect((await dashboard(platform)).body).toEqual({
    scope: 'platform',
    organizations: 2,
    active: 2,
    suspended: 0,
  });
});

const audit = (token: string) => request(app).get('/api/v1/audit').auth(token, { type: 'bearer' });

it('restricts organization audit and paginates tied timestamps without exposing metadata', async () => {
  const id = await create();
  await review(id, 'reject').send({ reason: 'POLICY' }).expect(200);
  await get('/' + id + '/history', beta).expect(404);
  await get('/' + id + '/history', platform).expect(403);
  await audit(viewer).expect(403);
  await audit(platform).expect(403);
  await audit(manager).query({ organization_id: randomUUID() }).expect(403);
  await audit(manager).query({ limit: 101 }).expect(422);

  const { rows } = await setup.query(
    `UPDATE audit_events SET occurred_at=now()+interval '1 day',
 metadata='{"secret":"private_metadata"}' WHERE resource_id=$1 RETURNING id`,
    [id],
  );
  const ids = rows.map((row) => row.id).sort();
  const history = await get('/' + id + '/history', viewer).expect(200);
  expect(history.body.items.map((item: { id: string }) => item.id)).toEqual(ids);
  expect(history.text).not.toContain('private_metadata');
  const first = await audit(manager).query({ limit: 1 }).expect(200);
  expect(first.body.next_cursor).toBe(ids[1]);
  const second = await audit(admin).query({ limit: 1, cursor: first.body.next_cursor }).expect(200);
  expect(second.body.items[0].id).toBe(ids[0]);
  expect(first.text + second.text).not.toContain('private_metadata');
  await audit(beta).query({ cursor: first.body.next_cursor }).expect(422);
  expect((await audit(beta).expect(200)).text).not.toContain(id);
  const filtered = await audit(manager).query({ event: 'DECISION_REJECTED' }).expect(200);
  expect(filtered.body.items[0]).toMatchObject({ decision_id: id, event: 'DECISION_REJECTED' });
});

it('restricts queue monitoring to platform accounts and distinguishes unavailable data', async () => {
  const queue = (token: string) =>
    request(app).get('/api/v1/queue').auth(token, { type: 'bearer' });
  await request(app).get('/api/v1/queue').expect(401);
  for (const token of [viewer, manager, admin, beta]) await queue(token).expect(403);
  expect((await queue(platform).expect(200)).body).toMatchObject({
    available: false,
    counts: null,
    worker: null,
    publisher: null,
  });
});

it('reconciles UTC days, exact action and filter drill-downs without double-counting failures', async () => {
  const daily = [12, 27, 19, 38, 25, 34, 43];
  await setup.query(
    `
    WITH sample AS (
      SELECT row_number() OVER (ORDER BY day_no,n) AS i, day_no
      FROM unnest($1::int[]) WITH ORDINALITY AS days(volume,day_no),
           generate_series(1,volume) n
    )
    INSERT INTO decisions (organization_id,customer_ref,decision,reason_codes,recommended_action,
      created_at,review_status,reviewer_id,reviewed_at,rejection_reason)
    SELECT u.organization_id,'sample_'||i,'nudge',ARRAY['TEST'],'REPORT',
      timestamptz '2024-02-24 00:00:00+00'+(day_no-1)*interval '1 day'
        + CASE WHEN i=198 THEN interval '23:59:59.999' ELSE interval '0' END,
      (CASE WHEN i<=24 THEN 'PENDING_APPROVAL' WHEN i<=180 THEN 'APPROVED' ELSE 'REJECTED' END)::"ReviewStatus",
      CASE WHEN i>24 THEN u.id END, CASE WHEN i>24 THEN now() END,
      CASE WHEN i>180 THEN 'POLICY'::"RejectionReason" END
    FROM sample CROSS JOIN users u WHERE u.email='manager@alpha.test'
 `,
    [daily],
  );
  await setup.query(`
    INSERT INTO actions (organization_id,decision_id,destination_version,payload,status)
    SELECT organization_id,id,1,'{}','HANDOFF_FAILED' FROM decisions
    WHERE recommended_action='REPORT' AND review_status='APPROVED' LIMIT 5
 `);
  const range = { from: '2024-02-24', to: '2024-03-01', action: 'REPORT' };
  const dashboard = (token = manager) =>
    request(app).get('/api/v1/dashboard').auth(token, { type: 'bearer' });
  const totals = (await dashboard().query(range).expect(200)).body;
  expect(totals).toMatchObject({ pending: 24, approved: 156, rejected: 18, failed: 5 });
  expect(totals.daily.map((day: { count: number }) => day.count)).toEqual(daily);
  expect((await dashboard(beta).query(range)).body).toMatchObject({
    pending: 0,
    approved: 0,
    rejected: 0,
    failed: 0,
  });
  const failures = { ...range, handoff_status: 'HANDOFF_FAILED', q: 'sample_' };
  expect((await get().query(failures).expect(200)).body.items).toHaveLength(5);
  expect((await dashboard().query(failures).expect(200)).body).toMatchObject({
    approved: 5,
    failed: 5,
  });
  expect((await get().query({ ...range, review_status: 'REJECTED' })).body.items).toHaveLength(18);
  expect((await dashboard().query({ ...range, action: 'REPORT_EXTRA' })).body.approved).toBe(0);
  const last = { ...range, from: range.to };
  expect((await dashboard().query(last)).body.daily).toEqual([{ date: range.to, count: 43 }]);
  expect((await get().query({ ...last, limit: 100 })).body.items).toHaveLength(43);
  for (const query of [
    { from: range.from },
    { ...range, to: '2024-01-01' },
    { ...range, to: '2024-04-01' },
    { ...range, to: '2024-02-30' },
  ]) {
    await dashboard().query(query).expect(422);
    await get().query(query).expect(422);
  }
});
