import express from 'express';
import type { Logger } from 'pino';

import type { ServiceRole } from './config/env.schema.js';
import { errorHandler, routeNotFound } from './middleware/error-handler.js';
import { requestLogger } from './middleware/request-logger.js';
import { docsRoutes } from './routes/docs.routes.js';
import { healthRoutes } from './routes/health.routes.js';
import type { HealthProbe } from './services/health.service.js';

export function createApp(
  role: ServiceRole,
  probe: HealthProbe,
  logger: Logger,
  routes?: express.Router,
) {
  const app = express();

  app.disable('x-powered-by');
  app.use(requestLogger(logger));
  app.use(express.json({ limit: '64kb' }));

  app.use('/health', healthRoutes(role, probe));

  if (role === 'api') {
    app.use(docsRoutes());
    if (routes) app.use('/api/v1', routes);
  }

  app.use(routeNotFound);
  app.use(errorHandler(logger));

  return app;
}
