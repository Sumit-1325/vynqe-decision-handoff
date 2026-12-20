import { Router, type RequestHandler } from 'express';
import type { ApiSettings } from '../config/env.schema.js';
import { PERMISSIONS } from '../constants/permissions.js';
import { onboardingController } from '../controllers/onboarding.controller.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { loginLimiter, requireOrigin, requireSession } from '../middleware/auth.js';
import { authorize, hasIdentityOverride } from '../middleware/authorize.js';
import { sendError } from '../middleware/error-handler.js';
import type { AuthService } from '../services/auth.service.js';
import { onboardingService } from '../services/onboarding.service.js';

const publicIdentity: RequestHandler = (req, res, next) => {
  if (hasIdentityOverride(req) || req.get('x-api-key') !== undefined)
    return sendError(res, 403, 'FORBIDDEN', 'Identity overrides are not allowed');
  next();
};

export function onboardingRoutes(db: PrismaClient, auth: AuthService, settings: ApiSettings) {
  const router = Router();
  const controller = onboardingController(
    onboardingService(db, settings.MOCK_ALIAS),
    auth,
    settings.APP_ORIGIN,
  );
  const admin = [requireSession(auth), authorize(PERMISSIONS.USERS_MANAGE)];
  const registration = [
    requireOrigin(settings.APP_ORIGIN),
    loginLimiter(settings.LOGIN_LIMIT, false),
    publicIdentity,
  ];

  router.post('/auth/signup', ...registration, controller.signup);
  router.post('/invitations/accept', ...registration, controller.accept);
  router.get('/invitations', ...admin, controller.list);
  router.post('/invitations', ...admin, controller.issue);
  router.post('/invitations/:id/resend', ...admin, controller.issue);
  router.delete('/invitations/:id', ...admin, controller.revoke);
  return router;
}
