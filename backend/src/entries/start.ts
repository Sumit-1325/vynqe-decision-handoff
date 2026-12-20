import { startHeartbeat } from '../jobs/heartbeat.js';
import { createQueue } from '../jobs/queue.js';
import { queueService } from '../services/queue.service.js';
import { mockDelivery } from '../clients/mock.js';
import { createApp } from '../app.js';
import { createHealthChecks } from '../clients/health.probes.js';
import type { ServiceRole } from '../config/env.schema.js';
import { loadEnvironment } from '../config/env.js';
import { createDatabase } from '../db/client.js';
import { createLogger } from '../logging/logger.js';
import { startPublisher } from '../jobs/publisher.js';
import { startWorker } from '../jobs/worker.js';
import { apiRoutes } from '../routes/api.routes.js';

export function start(role: ServiceRole) {
  const settings = loadEnvironment(role);
  const logger = createLogger(role, settings.LOG_LEVEL);

  const checks = createHealthChecks(settings.DATABASE_URL, settings.REDIS_URL, logger);
  const database = createDatabase(settings.DATABASE_URL);
  const monitor = role === 'api' ? createQueue(settings.REDIS_URL, logger) : undefined;
  const routes =
    monitor && 'JWT_SECRET' in settings
      ? apiRoutes(database, settings, queueService(checks.redis, monitor))
      : undefined;

  const publisher =
    role === 'publisher' ? startPublisher(database, settings.REDIS_URL, logger) : undefined;
  const worker =
    'WORKER_CONCURRENCY' in settings
      ? startWorker(database, settings, logger, mockDelivery(settings))
      : undefined;
  const jobs = publisher ?? worker;
  const stopHeartbeat =
    jobs && role !== 'api' ? startHeartbeat(checks.redis, role, jobs.ready) : undefined;

  async function probe() {
    const health = await checks.probe();
    if (!jobs) return health;
    return { ...health, dispatch: jobs.ready() ? jobs.dispatch : ('interrupted' as const) };
  }

  const app = createApp(role, probe, logger, routes);

  const server = app.listen(settings.PORT, () => {
    logger.info({ port: settings.PORT }, 'Listening');
  });

  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    const drained = new Promise<void>((resolve) => server.close(() => resolve()));
    stopHeartbeat?.();
    await Promise.all([drained, jobs?.close(), monitor?.close()]);
    await Promise.all([checks.close(), database.$disconnect()]);
    logger.info('Stopped');
  }

  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}
