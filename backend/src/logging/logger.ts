import { pino } from 'pino';
import type { DestinationStream } from 'pino';

export function createLogger(service: string, level: string, stream?: DestinationStream) {
  const fields = [
    'authorization',
    'cookie',
    'password',
    'confirm_password',
    'invitation_url',
    'token_hash',
    'token',
    'secret',
    'DATABASE_URL',
    'REDIS_URL',
    'MOCK_CREDENTIAL',
    'JWT_SECRET',
    'ALPHA_API_KEY',
    'BETA_API_KEY',
    'DEMO_PASSWORD',
    'MOCK_DB_PASSWORD',
    'apiKey',
    'access_token',
    'refresh_hash',
    'headers',
    'body',
  ];

  return pino(
    {
      level,
      base: { service },
      redact: { paths: [...fields, ...fields.map((key) => '*.' + key)], remove: true },
    },
    stream,
  );
}
