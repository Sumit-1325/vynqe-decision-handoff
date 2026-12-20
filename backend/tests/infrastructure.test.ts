import { describe, it, expect } from 'vitest';
import request from 'supertest';

import { createApp } from '../src/app.js';
import { createLogger } from '../src/logging/logger.js';

describe('service health', () => {
  const log = createLogger('test', 'silent');

  it.each(['worker', 'publisher'] as const)('keeps API routes off the %s process', async (role) => {
    const server = createApp(role, async () => ({ postgres: true, redis: true }), log);

    await request(server).get('/openapi.json').expect(404);
    await request(server).get('/docs/').expect(404);
    await request(server).get('/api/v1/me').expect(404);
    await request(server).post('/api/v1/auth/login').expect(404);
  });

  it.each([
    ['api', true, true, 200, 'ok'],
    ['api', true, false, 200, 'degraded'],
    ['api', false, true, 503, 'unavailable'],
    ['worker', true, false, 503, 'unavailable'],
    ['publisher', false, false, 503, 'unavailable'],
  ] as const)(
    'reports %s with postgres=%s redis=%s',
    async (role, postgres, redis, status, label) => {
      const server = createApp(role, async () => ({ postgres, redis }), log);

      await request(server).get('/health/live').expect(200, { status: 'ok', service: role });

      await request(server)
        .get('/health/ready')
        .expect(status, { service: role, status: label, postgres, redis });
    },
  );

  it('exposes publisher interruption even if both dependencies respond', async () => {
    const server = createApp(
      'publisher',
      async () => ({ postgres: true, redis: true, dispatch: 'interrupted' }),
      log,
    );
    await request(server).get('/health/ready').expect(503);
  });

  it('publishes API docs', async () => {
    const server = createApp('api', async () => ({ postgres: true, redis: true }), log);
    const response = await request(server).get('/openapi.json').expect(200);

    expect(response.body.paths).toHaveProperty('/health/ready');
    await request(server).get('/docs/').expect(200);
  });

  it('logs only safe fields and correlates errors', async () => {
    let output = '';
    const logger = createLogger('test', 'info', {
      write: (chunk) => {
        output += chunk;
      },
    });

    logger.info({
      req: { headers: { authorization: 'private-value' }, body: 'private-value' },
      password: 'private-value',
      confirm_password: 'private-value',
      invitation_url: 'private-value',
      token_hash: 'private-value',
      access_token: 'private-value',
      env: { ALPHA_API_KEY: 'private-value', DEMO_PASSWORD: 'private-value' },
    });

    const server = createApp(
      'api',
      async () => {
        throw new Error('private-value');
      },
      logger,
    );

    const response = await request(server)
      .get('/health/ready?key=private-value')
      .set('Authorization', 'private-value')
      .expect(500);

    expect(response.body.request_id).toBe(response.headers['x-request-id']);
    expect(output).toContain(response.body.request_id);
    expect(output + response.text).not.toContain('private-value');
  });

  it('bounds and validates JSON before routing', async () => {
    const server = createApp('api', async () => ({ postgres: true, redis: true }), log);

    await request(server).post('/').type('json').send('{').expect(400);
    await request(server)
      .post('/')
      .send({ data: 'x'.repeat(65536) })
      .expect(413);

    await request(server).get('/missing').expect(404);
  });
});
