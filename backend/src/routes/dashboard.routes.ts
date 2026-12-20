import { Router } from 'express';
import { PERMISSIONS } from '../constants/permissions.js';
import { dashboardController } from '../controllers/dashboard.controller.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { requireSession } from '../middleware/auth.js';
import { authorize } from '../middleware/authorize.js';
import type { AuthService } from '../services/auth.service.js';
import { dashboardService } from '../services/dashboard.service.js';

export function dashboardRoutes(database: PrismaClient, auth: AuthService) {
  const router = Router();
  router.get(
    '/',
    requireSession(auth),
    authorize(PERMISSIONS.DASHBOARD_READ, PERMISSIONS.PLATFORM_READ),
    dashboardController(dashboardService(database)),
  );
  return router;
}
