import { hash, verify } from 'argon2';

import type { ApiSettings } from '../config/env.schema.js';
import type { authRepository } from '../repositories/auth.repository.js';
import type { Login } from '../schemas/auth.schema.js';
import { refreshHash, refreshSecret, tokenService } from './token.service.js';

export type AuthService = ReturnType<typeof authService>;

export function authService(repository: ReturnType<typeof authRepository>, settings: ApiSettings) {
  const tokens = tokenService(settings);

  // Run an Argon2 verification for unknown emails as well.
  const dummyHash = hash(refreshSecret());

  async function issue(sessionId: string | null | undefined, secret: string) {
    if (!sessionId) return null;

    const identity = await repository.identity(sessionId);
    if (!identity) return null;

    const { expires_at, ...user } = identity;
    const accessToken = await tokens.sign(
      { sub: user.id, sid: sessionId, org: user.organization_id, role: user.role },
      expires_at,
    );

    return { accessToken, user, secret, expiresAt: expires_at };
  }

  async function login({ email, password }: Login) {
    const account = await repository.account(email);
    const valid = await verify(account?.password_hash ?? (await dummyHash), password);

    if (!account || !valid) return null;

    const secret = refreshSecret();
    const id = await repository.begin(account, refreshHash(secret), settings.SESSION_TTL_SECONDS);

    return issue(id, secret);
  }

  async function refresh(current: string) {
    const replacement = refreshSecret();
    const id = await repository.exchange(refreshHash(current), refreshHash(replacement));

    return issue(id, replacement);
  }

  async function logout(current: string) {
    await repository.exchange(refreshHash(current), null);
  }

  async function authenticate(accessToken: string) {
    const claims = await tokens.verify(accessToken);
    if (!claims) return null;

    const identity = await repository.identity(claims.sid);

    if (
      !identity ||
      identity.id !== claims.sub ||
      identity.role !== claims.role ||
      identity.organization_id !== claims.org
    ) {
      return null;
    }

    return {
      id: identity.id,
      name: identity.name,
      email: identity.email,
      role: identity.role,
      organization_id: identity.organization_id,
      organization_name: identity.organization_name,
    };
  }

  return { login, refresh, logout, authenticate };
}
