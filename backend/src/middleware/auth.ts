import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';

import { localOrigin, viteOrigin } from '../config/validators.js';
import type { AuthService } from '../services/auth.service.js';
import { sendError } from './error-handler.js';

export function requireOrigin(origin: string): RequestHandler {
  const allowed = origin === localOrigin ? [localOrigin, viteOrigin] : [origin];

  return (req, res, next) => {
    const source = req.get('origin');
    if (!source || !allowed.includes(source)) {
      return sendError(res, 403, 'INVALID_ORIGIN', 'Request origin is not allowed');
    }

    next();
  };
}

export function loginLimiter(limit: number, skipSuccessfulRequests = true) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => sendError(res, 429, 'LOGIN_LIMIT', 'Try again later'),
  });
}

export function requireSession(auth: AuthService): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer ([\w.-]+)$/i.exec(req.get('authorization') ?? '')?.[1];
    const user = token && (await auth.authenticate(token));

    if (!user) {
      return sendError(res, 401, 'INVALID_SESSION', 'Sign in again');
    }

    res.locals.user = user;
    next();
  };
}
