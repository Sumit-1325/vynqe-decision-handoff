import { z } from 'zod';

import {
  databaseUrl,
  destinationAlias,
  httpUrl,
  integerBetween,
  origin,
  redisUrl,
  secret,
} from './validators.js';

const sharedSettings = z.object({
  PORT: integerBetween(1, 65535).default(3000),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),

  DATABASE_URL: databaseUrl,
  REDIS_URL: redisUrl,
});

const apiSettings = sharedSettings.extend({
  APP_ORIGIN: origin,
  MOCK_ALIAS: destinationAlias,

  JWT_SECRET: secret,
  JWT_ISSUER: z.string().trim().min(1),
  JWT_AUDIENCE: z.string().trim().min(1),

  ACCESS_TTL_SECONDS: integerBetween(60, 3600).default(600),
  SESSION_TTL_SECONDS: integerBetween(3600, 2592000).default(604800),
  LOGIN_LIMIT: integerBetween(1, 1000).default(10),
});

const workerSettings = sharedSettings.extend({
  MOCK_ALIAS: destinationAlias,
  MOCK_URL: httpUrl,
  MOCK_DEDUPLICATES: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  MOCK_CREDENTIAL: secret,

  WEBHOOK_TIMEOUT_MS: integerBetween(100, 60_000),
  WORKER_CONCURRENCY: integerBetween(1, 100),

  RETRY_ATTEMPTS: integerBetween(1, 10),
  RETRY_DELAY_MS: integerBetween(100, 3_600_000),
});

export const environmentSchemas = {
  api: apiSettings,
  publisher: sharedSettings,
  worker: workerSettings,
};

export type ServiceRole = keyof typeof environmentSchemas;
export type ApiSettings = z.infer<typeof apiSettings>;
export type ServiceSettings = z.infer<(typeof environmentSchemas)[ServiceRole]>;
