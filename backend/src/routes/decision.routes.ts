import { Router } from 'express';
import { PERMISSIONS } from '../constants/permissions.js';
import { decisionController } from '../controllers/decision.controller.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { requireIngestionKey } from '../middleware/api-key.js';
import { requireSession } from '../middleware/auth.js';
import { authorize } from '../middleware/authorize.js';
import type { AuthService } from '../services/auth.service.js';
import { decisionService } from '../services/decision.service.js';

export function decisionRoutes(database: PrismaClient, auth: AuthService) {
  const router = Router();
  const controller = decisionController(decisionService(database));
  const read = authorize(PERMISSIONS.DECISION_READ);

  router.post('/', requireIngestionKey(database), controller.create);

  router.use(requireSession(auth));
  router.get('/', read, controller.list);
  router.get('/:id', read, controller.detail);
  router.post('/:id/approve', authorize(PERMISSIONS.DECISION_APPROVE), controller.approve);
  router.post('/:id/reject', authorize(PERMISSIONS.DECISION_REJECT), controller.reject);

  return router;
}
