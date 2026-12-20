import { Router } from 'express';
import { PERMISSIONS } from '../constants/permissions.js';
import { auditController } from '../controllers/audit.controller.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { requireSession } from '../middleware/auth.js';
import { authorize } from '../middleware/authorize.js';
import { auditService } from '../services/audit.service.js';
import type { AuthService } from '../services/auth.service.js';

export function auditRoutes(database: PrismaClient, auth: AuthService) {
  const router = Router();
  const controller = auditController(auditService(database));

  router.get('/audit', requireSession(auth), authorize(PERMISSIONS.AUDIT_READ), controller.list);
  router.get(
    '/decisions/:id/history',
    requireSession(auth),
    authorize(PERMISSIONS.HISTORY_READ),
    controller.history,
  );

  return router;
}
