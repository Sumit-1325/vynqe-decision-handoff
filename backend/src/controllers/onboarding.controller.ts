import type { RequestHandler, Response } from 'express';
import { z } from 'zod';
import { localOrigin, viteOrigin } from '../config/validators.js';
import { refreshCookie } from '../config/refresh-cookie.js';
import { sendError } from '../middleware/error-handler.js';
import { resourceId } from '../schemas/administration.schema.js';
import { signupBody, invitationBody, acceptanceBody } from '../schemas/onboarding.schema.js';
import type { AuthService } from '../services/auth.service.js';
import type { onboardingService } from '../services/onboarding.service.js';
import { context } from './administration.controller.js';
import { sendSession } from './auth.controller.js';

const empty = z.strictObject({});
function failure(res: Response, result: string) {
  switch (result) {
    case 'duplicate':
      sendError(res, 409, 'DUPLICATE', 'Email already registered or invitation pending');
      break;
    case 'missing':
      sendError(res, 404, 'INVALID_INVITATION', 'Invitation unavailable or expired');
      break;
    case 'forbidden':
      sendError(res, 403, 'FORBIDDEN', 'Access denied');
      break;
    default:
      resourceId.parse(result);
      return false;
  }
  return true;
}

export function onboardingController(
  service: ReturnType<typeof onboardingService>,
  auth: AuthService,
  origin: string,
) {
  const signup: RequestHandler = async (req, res) => {
    const input = signupBody.parse(req.body);
    const result = await service.signup(res.get('X-Request-ID')!, input);
    if (failure(res, result)) return;
    const session = await auth.login(input);
    if (!session)
      return sendError(res, 401, 'SIGN_IN_REQUIRED', 'Account created. Sign in to continue.');
    sendSession(res.status(201), session, refreshCookie(origin, req.get('origin')));
  };

  const list: RequestHandler = async (_req, res) => {
    res.json({ items: await service.list(context(res).organizationId) });
  };

  const issue: RequestHandler = async (req, res) => {
    // Never return live bearer links from a deployed workspace.
    if (origin !== localOrigin)
      return sendError(res, 503, 'DELIVERY_DISABLED', 'Invitation delivery is not configured');
    const resend = req.params.id !== undefined;
    if (resend) empty.parse(req.body ?? {});
    const target = resend ? resourceId.parse(req.params.id) : invitationBody.parse(req.body);
    const { id, secret } = await service.issue(context(res), target);
    if (failure(res, id)) return;
    const base = req.get('origin') === viteOrigin ? viteOrigin : localOrigin;
    res
      .status(resend ? 200 : 201)
      .json({ id, invitation_url: base + '/accept-invitation#' + secret });
  };

  const revoke: RequestHandler = async (req, res) => {
    empty.parse(req.body ?? {});
    const result = await service.revoke(context(res), resourceId.parse(req.params.id));
    if (!failure(res, result)) res.sendStatus(204);
  };

  const accept: RequestHandler = async (req, res) => {
    const result = await service.accept(res.get('X-Request-ID')!, acceptanceBody.parse(req.body));
    if (!failure(res, result)) res.status(201).json({ id: result });
  };

  return { signup, list, issue, revoke, accept };
}
