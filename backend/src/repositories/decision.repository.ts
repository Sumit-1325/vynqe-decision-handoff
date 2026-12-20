import { z } from 'zod';
import type { TenantClient } from '../db/tenant.js';
import type { Prisma } from '../generated/prisma/client.js';
import { dayMs } from '../schemas/decision.schema.js';
import type { Filters, Recommendation, Review } from '../schemas/decision.schema.js';

const include = {
  action: {
    select: {
      id: true,
      trackingId: true,
      status: true,
      cycle: true,
      nextRunAt: true,
      receiptId: true,
    },
  },
  reviewer: { select: { name: true } },
} satisfies Prisma.DecisionInclude;

export type DecisionRecord = Prisma.DecisionGetPayload<{ include: typeof include }>;

export function decisions(tx: TenantClient, organizationId: string) {
  function create(input: Recommendation) {
    return tx.decision.create({
      data: {
        organizationId,
        customerRef: input.customer_ref,
        decision: input.decision,
        reasonCodes: input.reason_codes,
        recommendedAction: input.recommended_action,
        approvalRequired: input.approval_required,
      },
    });
  }

  function find(id: string) {
    return tx.decision.findFirst({ where: { organizationId, id }, include });
  }

  async function list(filters: Filters) {
    const { q, review_status, handoff_status, cursor, limit } = filters;
    const where: Prisma.DecisionWhereInput = { organizationId };
    if (filters.action) where.recommendedAction = filters.action;
    if (filters.from && filters.to) {
      where.createdAt = {
        gte: new Date(filters.from),
        lt: new Date(Date.parse(filters.to) + dayMs),
      };
    }
    if (review_status) where.reviewStatus = review_status;
    if (handoff_status) where.action = { is: { status: handoff_status } };

    if (q) {
      const contains = q.replace(/[\\%_]/g, '\\$&');
      const search = { contains, mode: 'insensitive' } as const;
      where.OR = [{ customerRef: search }, { decision: search }, { recommendedAction: search }];
      if (z.uuid().safeParse(q).success)
        where.OR.push({ id: q }, { action: { is: { trackingId: q } } });
    }

    if (cursor) {
      const anchor = await tx.decision.findFirst({
        where: { id: cursor, organizationId },
        select: { createdAt: true },
      });
      if (!anchor) return null;
      where.AND = {
        OR: [
          { createdAt: { lt: anchor.createdAt } },
          { createdAt: anchor.createdAt, id: { lt: cursor } },
        ],
      };
    }

    return tx.decision.findMany({
      where,
      include,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
  }

  function claim(id: string, reviewerId: string, review: Review) {
    return tx.decision.updateMany({
      where: { organizationId, id, reviewStatus: 'PENDING_APPROVAL' },
      data: {
        reviewStatus: review.status,
        reviewerId,
        reviewedAt: new Date(),
        ...(review.status === 'REJECTED'
          ? { rejectionReason: review.reason, comment: review.comment || null }
          : {}),
      },
    });
  }

  return { create, find, list, claim };
}
