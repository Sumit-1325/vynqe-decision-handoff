import { Pool } from 'pg';
import { Redis } from 'ioredis';
import type { Logger } from 'pino';

import type { Health } from '../services/health.service.js';

export function createHealthChecks(databaseUrl: string, redisUrl: string, logger: Logger) {
  let previous: Health | undefined;

  const pool = new Pool({
    connectionString: databaseUrl,
    max: 2,
    connectionTimeoutMillis: 1500,
    query_timeout: 1500,
  });

  // An idle connection may drop between probes. The next probe opens a new connection.
  pool.on('error', () => {});

  const redis = new Redis(redisUrl, {
    enableOfflineQueue: false,
    connectTimeout: 1500,
    commandTimeout: 1500,
    maxRetriesPerRequest: 1,
  });

  // Report outages via the health transition log, without emitting connection details.
  redis.on('error', () => {});

  return {
    redis,
    async probe(): Promise<Health> {
      const [postgres, queue] = await Promise.allSettled([pool.query('SELECT 1'), redis.ping()]);

      const current = {
        postgres: postgres.status === 'fulfilled',
        redis: queue.status === 'fulfilled' && queue.value === 'PONG',
      };

      if (previous?.postgres !== current.postgres || previous.redis !== current.redis) {
        logger.info(current, 'Dependency status changed');
        previous = current;
      }

      return current;
    },

    async close() {
      redis.disconnect();
      await pool.end();
    },
  };
}
