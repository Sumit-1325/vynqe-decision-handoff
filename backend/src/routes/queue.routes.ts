import { Router } from 'express';
import { PERMISSIONS } from '../constants/permissions.js';
import { queueController } from '../controllers/queue.controller.js';
import { requireSession } from '../middleware/auth.js';
import { authorize } from '../middleware/authorize.js';
import type { AuthService } from '../services/auth.service.js';
import { unavailable, type QueueReader } from '../services/queue.service.js';

export function queueRoutes(auth: AuthService, read: QueueReader = async () => unavailable()) {
  const router = Router();
  router.get('/', requireSession(auth), authorize(PERMISSIONS.QUEUE_READ), queueController(read));
  return router;
}
