import { randomBytes, randomUUID } from 'node:crypto';

import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';

import { tokenService } from '../../src/services/token.service.js';

const options = {
  JWT_SECRET: randomBytes(32).toString('hex'),
  JWT_ISSUER: 'test-api',
  JWT_AUDIENCE: 'test-web',
  ACCESS_TTL_SECONDS: 600,
};

const tokens = tokenService(options);

const claims = {
  sub: randomUUID(),
  sid: randomUUID(),
  org: randomUUID(),
  role: 'MANAGER',
} as const;

describe('access tokens', () => {
  it('validates a signed identity and rejects tampered claims', async () => {
    const token = await tokens.sign(claims, new Date(Date.now() + 60000));
    expect(await tokens.verify(token)).toEqual(claims);

    const [header, , signature] = token.split('.');
    const changed = Buffer.from(JSON.stringify({ ...claims, role: 'SUPER_ADMIN' })).toString(
      'base64url',
    );

    expect(await tokens.verify([header, changed, signature].join('.'))).toBeNull();
  });

  it('caps access at the session expiry', async () => {
    const token = await tokens.sign(claims, new Date(Date.now() - 1000));

    expect(await tokens.verify(token)).toBeNull();
  });

  it.each([
    ['HS384', options.JWT_ISSUER, options.JWT_AUDIENCE],
    ['HS256', 'other-api', options.JWT_AUDIENCE],
    ['HS256', options.JWT_ISSUER, 'other-client'],
  ])(
    'rejects an unexpected algorithm, issuer or audience (%s %s %s)',
    async (alg, issuer, audience) => {
      const token = await new SignJWT(claims)
        .setProtectedHeader({ alg, typ: 'JWT' })
        .setIssuedAt()
        .setExpirationTime('5m')
        .setIssuer(issuer)
        .setAudience(audience)
        .sign(new TextEncoder().encode(options.JWT_SECRET));

      expect(await tokens.verify(token)).toBeNull();
    },
  );
});
