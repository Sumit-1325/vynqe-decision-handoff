import { Router } from 'express';

import type { ApiSettings } from '../config/env.schema.js';
import { PERMISSIONS } from '../constants/permissions.js';
import { authController } from '../controllers/auth.controller.js';
import { loginLimiter, requireOrigin, requireSession } from '../middleware/auth.js';
import { authorize } from '../middleware/authorize.js';
import type { AuthService } from '../services/auth.service.js';

export function authRoutes(auth: AuthService, settings: ApiSettings) {
  const router = Router();
  const controller = authController(auth, settings.APP_ORIGIN);

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  const origin = requireOrigin(settings.APP_ORIGIN);
  router.post('/auth/login', origin, loginLimiter(settings.LOGIN_LIMIT), controller.login);
  router.post('/auth/refresh', origin, controller.refresh);
  router.post('/auth/logout', origin, controller.logout);

  router.get('/me', requireSession(auth), authorize(PERMISSIONS.PROFILE_READ), controller.me);

  return router;
}
