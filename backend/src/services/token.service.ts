import { createHash, randomBytes } from 'node:crypto';

import { SignJWT, errors, jwtVerify } from 'jose';

import type { ApiSettings } from '../config/env.schema.js';
import { accessClaims, type AccessClaims } from '../schemas/auth.schema.js';

export function refreshSecret() {
  return randomBytes(32).toString('base64url');
}

export function refreshHash(secret: string) {
  return createHash('sha256').update(secret).digest('hex');
}

type TokenSettings = Pick<
  ApiSettings,
  'JWT_SECRET' | 'JWT_ISSUER' | 'JWT_AUDIENCE' | 'ACCESS_TTL_SECONDS'
>;

export function tokenService(settings: TokenSettings) {
  const key = new TextEncoder().encode(settings.JWT_SECRET);
  const issuer = settings.JWT_ISSUER;
  const audience = settings.JWT_AUDIENCE;

  function sign(claims: AccessClaims, sessionExpiry: Date) {
    const now = Math.floor(Date.now() / 1000);
    const expiry = Math.min(
      now + settings.ACCESS_TTL_SECONDS,
      Math.floor(sessionExpiry.getTime() / 1000),
    );

    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuedAt(now)
      .setIssuer(issuer)
      .setAudience(audience)
      .setExpirationTime(expiry)
      .sign(key);
  }

  async function verify(token: string) {
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: ['HS256'],
        issuer,
        audience,
        typ: 'JWT',
        requiredClaims: ['exp', 'iat'],
        maxTokenAge: settings.ACCESS_TTL_SECONDS,
      });

      const result = accessClaims.safeParse(payload);
      return result.success ? result.data : null;
    } catch (error) {
      if (error instanceof errors.JOSEError) return null;
      throw error;
    }
  }

  return { sign, verify };
}
