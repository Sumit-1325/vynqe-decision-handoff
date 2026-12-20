import { parse } from 'cookie';
import type { Request, RequestHandler, Response } from 'express';

import { refreshCookie } from '../config/refresh-cookie.js';
import { permissionsFor } from '../constants/permissions.js';
import type { SessionUser } from '../schemas/auth.schema.js';
import { sendError } from '../middleware/error-handler.js';
import { loginBody } from '../schemas/auth.schema.js';
import type { AuthService } from '../services/auth.service.js';

function readRefresh(req: Request, cookieName: string) {
  const secret = parse(req.headers.cookie ?? '')[cookieName];

  return secret && /^[\w-]{43}$/.test(secret) ? secret : null;
}

type Session = NonNullable<Awaited<ReturnType<AuthService['login']>>>;

function profile(user: SessionUser) {
  return { ...user, permissions: permissionsFor(user) };
}

export function sendSession(
  res: Response,
  session: Session,
  cookie: ReturnType<typeof refreshCookie>,
) {
  res.cookie(cookie.name, session.secret, { ...cookie.options, expires: session.expiresAt });
  res.json({ access_token: session.accessToken, user: profile(session.user) });
}

export function authController(auth: AuthService, origin: string) {
  const login: RequestHandler = async (req, res) => {
    const input = loginBody.safeParse(req.body);

    if (!input.success) {
      return sendError(res, 422, 'INVALID_LOGIN', 'Provide only a valid email and password');
    }

    const session = await auth.login(input.data);
    if (!session) {
      return sendError(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    sendSession(res, session, refreshCookie(origin, req.get('origin')));
  };

  const refresh: RequestHandler = async (req, res) => {
    const cookie = refreshCookie(origin, req.get('origin'));
    const secret = readRefresh(req, cookie.name);
    const session = secret && (await auth.refresh(secret));

    if (!session) {
      res.clearCookie(cookie.name, cookie.options);
      return sendError(res, 401, 'INVALID_SESSION', 'Sign in again');
    }

    sendSession(res, session, cookie);
  };

  const logout: RequestHandler = async (req, res) => {
    const cookie = refreshCookie(origin, req.get('origin'));
    const secret = readRefresh(req, cookie.name);
    if (secret) await auth.logout(secret);

    res.clearCookie(cookie.name, cookie.options);
    res.sendStatus(204);
  };

  const me: RequestHandler = (_req, res) => {
    res.json(profile(res.locals.user));
  };

  return { login, refresh, logout, me };
}
