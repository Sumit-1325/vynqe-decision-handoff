import { Router } from 'express';
import { PERMISSIONS } from '../constants/permissions.js';
import { retryController } from '../controllers/action.controller.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { requireSession } from '../middleware/auth.js';
import { authorize } from '../middleware/authorize.js';
import { actionService } from '../services/action.service.js';
import type { AuthService } from '../services/auth.service.js';

export function actionRoutes(database: PrismaClient, auth: AuthService) {
  const router = Router();
  router.post(
    '/:id/retry',
    requireSession(auth),
    authorize(PERMISSIONS.HANDOFF_RETRY),
    retryController(actionService(database)),
  );
  return router;
}
