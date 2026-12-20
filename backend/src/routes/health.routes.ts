import { Router } from 'express';

import type { ServiceRole } from '../config/env.schema.js';
import { healthController } from '../controllers/health.controller.js';
import type { HealthProbe } from '../services/health.service.js';

export function healthRoutes(role: ServiceRole, probe: HealthProbe) {
  const router = Router();
  const controller = healthController(role, probe);

  router.get('/live', controller.live);
  router.get('/ready', controller.ready);

  return router;
}
