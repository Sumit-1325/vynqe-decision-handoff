import { Router } from 'express';
import { PERMISSIONS } from '../constants/permissions.js';
import { administrationController } from '../controllers/administration.controller.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { requireSession } from '../middleware/auth.js';
import { authorize } from '../middleware/authorize.js';
import { administrationService } from '../services/administration.service.js';
import type { AuthService } from '../services/auth.service.js';

export function administrationRoutes(database: PrismaClient, auth: AuthService, alias: string) {
  const router = Router();
  const controller = administrationController(administrationService(database, alias));
  const session = requireSession(auth);
  const platform = authorize(PERMISSIONS.ORGANIZATIONS_MANAGE);
  const membership = authorize(PERMISSIONS.USERS_MANAGE);
  const destination = authorize(PERMISSIONS.WEBHOOK_MANAGE);

  router.get('/organizations', session, platform, controller.organizations);
  router.post('/organizations', session, platform, controller.provision);
  router.patch('/organizations/:id', session, platform, controller.setStatus);

  router.get('/users', session, membership, controller.users);
  router.post('/users', session, membership, controller.createUser);
  router.patch('/users/:id', session, membership, controller.updateUser);

  router.get('/webhook', session, destination, controller.webhook);
  router.put('/webhook', session, destination, controller.publish);

  return router;
}
