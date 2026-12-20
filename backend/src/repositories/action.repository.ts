import { randomUUID } from 'node:crypto';
import type { TenantClient } from '../db/tenant.js';
import type { DecisionRecord } from './decision.repository.js';

export async function scheduleAction(tx: TenantClient, decision: DecisionRecord) {
  const { organizationId, id: decisionId } = decision;
  const destination = await tx.webhookConfig.findFirst({
    where: { organizationId },
    orderBy: { version: 'desc' },
    select: { version: true },
  });
  if (!destination) throw new MissingDestination();

  const id = randomUUID();
  const trackingId = randomUUID();
  const action = await tx.action.create({
    data: {
      id,
      organizationId,
      decisionId,
      trackingId,
      destinationVersion: destination.version,
      payload: {
        action_id: id,
        tracking_id: trackingId,
        decision_id: decisionId,
        customer_ref: decision.customerRef,
        recommended_action: decision.recommendedAction,
      },
    },
    select: {
      id: true,
      trackingId: true,
      status: true,
      cycle: true,
      nextRunAt: true,
      receiptId: true,
    },
  });

  await tx.outbox.create({ data: { organizationId, actionId: id, cycle: action.cycle } });
  return action;
}

export class MissingDestination extends Error {}

export async function retryFailed(tx: TenantClient, organizationId: string, id: string) {
  const [action] = await tx.action.updateManyAndReturn({
    where: { organizationId, id, status: 'HANDOFF_FAILED' },
    data: {
      cycle: { increment: 1 },
      status: 'PENDING_DISPATCH',
      nextRunAt: null,
      claimToken: null,
      leaseUntil: null,
    },
    select: { cycle: true, trackingId: true, decisionId: true },
  });
  if (!action) return null;

  await tx.outbox.create({ data: { organizationId, actionId: id, cycle: action.cycle } });
  return action;
}
