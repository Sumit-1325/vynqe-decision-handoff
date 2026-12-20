import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { localOrigin } from '../src/config/validators.js';
import { createDatabase } from '../src/db/client.js';
import { withTenant, type TenantClient } from '../src/db/tenant.js';
import { scheduleAction } from '../src/repositories/action.repository.js';
import { recordDecisionEvent } from '../src/repositories/audit.repository.js';
import { decisions } from '../src/repositories/decision.repository.js';
import { dayMs } from '../src/schemas/decision.schema.js';
import { authenticateIngestionKey } from '../src/services/ingestion-key.js';
import { connections } from './database.ts';

const env = parseEnv(readFileSync('.env', 'utf8'));
if (env.APP_ORIGIN !== localOrigin || env.MOCK_URL !== 'http://mock:4000/webhook') {
  throw new Error('Demo records require the local Compose workspace and mock.');
}

const database = createDatabase(connections().runtime);
const examples = [
  ['nudge', 'ELIGIBLE_FOR_REACTIVATION', 'SEND_REACTIVATION_MESSAGE'],
  ['follow_up', 'ABANDONED_CART', 'SEND_CART_REMINDER'],
  ['retain', 'LOYALTY_MILESTONE', 'OFFER_REWARD'],
  ['remind', 'UPCOMING_RENEWAL', 'SEND_RENEWAL_REMINDER'],
] as const;

// Insert the simulated failure before the outbox becomes visible to the publisher.
// The normal retry button can then start a new cycle against the real local mock.
async function failedAttempt(tx: TenantClient, organizationId: string, actionId: string) {
  const now = new Date();
  const status = 'HANDOFF_FAILED';
  await tx.action.update({ where: { id: actionId }, data: { status } });
  await tx.outbox.updateMany({
    where: { organizationId, actionId, cycle: 1 },
    data: { publishedAt: now },
  });
  await tx.attempt.create({
    data: {
      organizationId,
      actionId,
      cycle: 1,
      attemptNo: 1,
      startedAt: now,
      finishedAt: now,
      httpStatus: 400,
      errorClass: 'HTTP_400',
      outcome: { status },
    },
  });
  await tx.auditEvent.create({
    data: {
      organizationId,
      resourceId: actionId,
      actor: 'WORKER',
      event: status,
      requestId: randomUUID(),
      metadata: { cycle: 1, attempt: 1, simulated: true },
    },
  });
}

async function populate(slug: 'alpha' | 'beta', key: string | undefined, count: number) {
  const org = await authenticateIngestionKey(database, key);
  if (!org) throw new Error('Check the local demo tenant seed and credentials.');

  return withTenant(database, org, async (tx) => {
    const manager = await tx.user.findFirst({
      where: {
        organizationId: org,
        email: 'manager@' + slug + '.test',
        role: 'MANAGER',
        active: true,
        organization: { slug },
      },
      select: { id: true },
    });
    if (!manager) throw new Error('Missing active demo manager for ' + slug);

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${org}, 16))`;
    const repository = decisions(tx, org);
    let inserted = 0;
    for (let i = 0; i < count; i++) {
      const customerRef = 'DEMO-' + slug.toUpperCase() + '-' + (1001 + i);
      if (
        await tx.decision.findFirst({
          where: { organizationId: org, customerRef },
          select: { id: true },
        })
      )
        continue;
      const [decision, reason, recommendedAction] = examples[i % examples.length]!;
      const createdAt = new Date(Date.now() - (i % 7) * dayMs - i * 60000);
      const row = await tx.decision.create({
        data: {
          organizationId: org,
          customerRef,
          decision,
          reasonCodes: [reason],
          recommendedAction,
          createdAt,
        },
      });
      inserted++;
      await tx.auditEvent.create({
        data: {
          organizationId: org,
          resourceId: row.id,
          actor: 'INGESTION',
          requestId: randomUUID(),
          event: 'DECISION_CREATED',
          occurredAt: createdAt,
        },
      });

      if (i % 3 === 0) continue;
      const context = { organizationId: org, actor: manager.id, requestId: randomUUID() };
      if (i % 3 === 2) {
        const reason = i % 2 === 0 ? 'ALREADY_CONTACTED' : 'INELIGIBLE';
        await repository.claim(row.id, manager.id, { status: 'REJECTED', reason });
        await recordDecisionEvent(tx, context, row.id, 'DECISION_REJECTED', { reason });
        continue;
      }

      await repository.claim(row.id, manager.id, { status: 'APPROVED' });
      const action = await scheduleAction(tx, (await repository.find(row.id))!);
      await recordDecisionEvent(tx, context, row.id, 'DECISION_APPROVED', {
        action_id: action.id,
        tracking_id: action.trackingId,
      });
      if (i === 1) await failedAttempt(tx, org, action.id);
    }
    return inserted;
  });
}

try {
  const alpha = await populate('alpha', env.ALPHA_API_KEY, 18);
  const beta = await populate('beta', env.BETA_API_KEY, 9);
  console.log('Inserted demo decisions. Alpha:', alpha, 'Beta:', beta);
} finally {
  await database.$disconnect();
}
