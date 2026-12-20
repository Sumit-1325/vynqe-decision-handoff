import type { PrismaClient } from '../generated/prisma/client.js';
import type { SessionUser } from '../schemas/auth.schema.js';

type Account = { user_id: string; password_hash: string };
type SessionId = { id: string | null };
type Identity = SessionUser & { expires_at: Date };

export function authRepository(db: PrismaClient) {
  async function account(email: string) {
    const [row] = await db.$queryRaw<Account[]>`
      SELECT * FROM public.login_account(${email})
    `;

    return row;
  }

  async function identity(sessionId: string) {
    const [row] = await db.$queryRaw<Identity[]>`
      SELECT * FROM public.session_identity(${sessionId}::uuid)
    `;

    return row;
  }

  async function begin(account: Account, digest: string, lifetime: number) {
    const [row] = await db.$queryRaw<SessionId[]>`
      SELECT public.begin_session(
        ${account.user_id}::uuid, ${account.password_hash}, ${digest}, ${lifetime}::integer
      ) AS id
    `;

    return row?.id;
  }

  async function exchange(current: string, replacement: string | null) {
    // Commit replay revocation even when the exchange returns no new session.
    const [row] = await db.$queryRaw<SessionId[]>`
      SELECT public.exchange_session(${current}, ${replacement}::text) AS id
    `;

    return row?.id;
  }

  return { account, identity, begin, exchange };
}
