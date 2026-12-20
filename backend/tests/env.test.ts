import { describe, expect, it } from 'vitest';

import { loadEnvironment } from '../src/config/env.js';

const base = {
  DATABASE_URL: 'postgresql://user:fixture@localhost/db',
  REDIS_URL: 'redis://localhost',
};

const worker = {
  ...base,
  MOCK_ALIAS: 'local',
  MOCK_URL: 'http://mock:4000/webhook',
  MOCK_CREDENTIAL: 'x'.repeat(32),
  WORKER_CONCURRENCY: '4',
  WEBHOOK_TIMEOUT_MS: '1000',
  RETRY_ATTEMPTS: '5',
  RETRY_DELAY_MS: '30000',
};

describe('configuration', () => {
  it('keeps publisher credentials scoped', () => {
    expect(loadEnvironment('publisher', worker)).not.toHaveProperty('MOCK_CREDENTIAL');
  });

  it('identifies bad settings without their values', () => {
    expect(() => loadEnvironment('api', { ...base, JWT_SECRET: 'bad-input' })).toThrow(
      /JWT_SECRET/,
    );
    expect(() => loadEnvironment('api', { ...base, JWT_SECRET: 'bad-input' })).not.toThrow(
      /bad-input/,
    );
  });

  it.each([
    'DATABASE_URL',
    'REDIS_URL',
    'MOCK_ALIAS',
    'MOCK_URL',
    'MOCK_CREDENTIAL',
    'WEBHOOK_TIMEOUT_MS',
    'WORKER_CONCURRENCY',
    'RETRY_ATTEMPTS',
    'RETRY_DELAY_MS',
  ])('rejects invalid %s', (field) => {
    expect(() => loadEnvironment('worker', { ...worker, [field]: '' })).toThrow(field);
  });

  it('accepts valid worker settings', () =>
    expect(loadEnvironment('worker', worker)).toMatchObject({ WORKER_CONCURRENCY: 4 }));
});

describe('API configuration', () => {
  const api = {
    ...base,
    JWT_SECRET: 'x'.repeat(32),
    JWT_ISSUER: 'issuer',
    JWT_AUDIENCE: 'audience',
    MOCK_ALIAS: 'local',
    APP_ORIGIN: 'http://localhost:8080',
  };

  it('applies defaults and strips worker secrets', () => {
    const settings = loadEnvironment('api', { ...worker, ...api });

    expect(settings).toMatchObject({ PORT: 3000, LOG_LEVEL: 'info' });
    expect(settings).not.toHaveProperty('MOCK_CREDENTIAL');
  });

  it.each([
    'invalid',
    'http://example.test',
    'http://localhost:8081',
    'http://localhost.example.test:8080',
    'http://user@localhost',
    'https://example.test/path',
  ])('rejects an invalid origin %s', (origin) => {
    expect(() => loadEnvironment('api', { ...api, APP_ORIGIN: origin })).toThrow('APP_ORIGIN');
  });
});
