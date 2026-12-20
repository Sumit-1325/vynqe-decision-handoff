import { hash } from 'argon2';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { AuditContext } from '../repositories/audit.repository.js';
import { authRepository } from '../repositories/auth.repository.js';
import { onboardingRepository } from '../repositories/onboarding.repository.js';
import type { Signup, Acceptance, Invitation } from '../schemas/onboarding.schema.js';
import { refreshHash, refreshSecret } from './token.service.js';

export function onboardingService(db: PrismaClient, alias: string) {
  const repository = onboardingRepository(db);
  const accounts = authRepository(db);

  async function signup(request: string, input: Signup) {
    // The unique email constraint also protects the race after this availability check.
    if (await accounts.account(input.email)) return 'duplicate';
    return repository.register(request, input, await hash(input.password), alias);
  }

  async function issue(context: AuditContext, target: Invitation | string) {
    const secret = refreshSecret();
    const digest = refreshHash(secret);
    const id =
      typeof target === 'string'
        ? await repository.change(context, target, digest)
        : await repository.invite(context, target, digest);
    return { id, secret };
  }

  async function accept(request: string, input: Acceptance) {
    return repository.accept(
      request,
      refreshHash(input.token),
      input.name,
      await hash(input.password),
    );
  }

  return {
    signup,
    issue,
    accept,
    list: repository.list,
    revoke: (context: AuditContext, id: string) => repository.change(context, id, null),
  };
}
