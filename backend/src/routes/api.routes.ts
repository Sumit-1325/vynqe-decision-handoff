import { onboardingRoutes } from './onboarding.routes.js';
import { queueRoutes } from './queue.routes.js';
import type { QueueReader } from '../services/queue.service.js';
import { administrationRoutes } from './administration.routes.js';
import { auditRoutes } from './audit.routes.js';
import { actionRoutes } from './action.routes.js';
import { dashboardRoutes } from './dashboard.routes.js';
import type { ApiSettings } from '../config/env.schema.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { authRepository } from '../repositories/auth.repository.js';
import { authService } from '../services/auth.service.js';
import { authRoutes } from './auth.routes.js';
import { decisionRoutes } from './decision.routes.js';

export function apiRoutes(database: PrismaClient, settings: ApiSettings, readQueue?: QueueReader) {
  const auth = authService(authRepository(database), settings);
  const router = authRoutes(auth, settings);
  router.use(onboardingRoutes(database, auth, settings));
  router.use(administrationRoutes(database, auth, settings.MOCK_ALIAS));
  router.use(auditRoutes(database, auth));
  router.use('/queue', queueRoutes(auth, readQueue));
  router.use('/dashboard', dashboardRoutes(database, auth));
  router.use('/decisions', decisionRoutes(database, auth));
  router.use('/actions', actionRoutes(database, auth));
  return router;
}
