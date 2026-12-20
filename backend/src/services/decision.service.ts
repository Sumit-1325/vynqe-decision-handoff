import { attemptSummaries } from '../repositories/history.repository.js';
import { withTenant } from '../db/tenant.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { scheduleAction } from '../repositories/action.repository.js';
import { recordDecisionEvent, type AuditContext } from '../repositories/audit.repository.js';
import { decisions, type DecisionRecord } from '../repositories/decision.repository.js';
import type { Recommendation, Filters, Review } from '../schemas/decision.schema.js';

function present(row: DecisionRecord) {
  return {
    decision_id: row.id,
    customer_ref: row.customerRef,
    decision: row.decision,
    reason_codes: row.reasonCodes,
    recommended_action: row.recommendedAction,
    approval_required: row.approvalRequired,
    contract_version: row.contractVersion,
    created_at: row.createdAt,
    status: row.reviewStatus,
    reviewer_id: row.reviewerId,
    reviewer_name: row.reviewer?.name ?? null,
    reviewed_at: row.reviewedAt,
    rejection_reason: row.rejectionReason,
    comment: row.comment,
    action_id: row.action?.id ?? null,
    tracking_id: row.action?.trackingId ?? null,
    cycle: row.action?.cycle ?? null,
    receipt_id: row.action?.receiptId ?? null,
    next_run_at: row.action?.nextRunAt ?? null,
    handoff_status: row.action?.status ?? null,
  };
}

export function decisionService(database: PrismaClient) {
  function create(context: AuditContext, input: Recommendation) {
    return withTenant(database, context.organizationId, async (tx) => {
      const row = await decisions(tx, context.organizationId).create(input);
      await recordDecisionEvent(tx, context, row.id, 'DECISION_CREATED');
      return {
        decision_id: row.id,
        status: row.reviewStatus,
        created_at: row.createdAt,
        contract_version: row.contractVersion,
      };
    });
  }

  function detail(organizationId: string, id: string) {
    return withTenant(database, organizationId, async (tx) => {
      const row = await decisions(tx, organizationId).find(id);
      return row ? present(row) : null;
    });
  }

  function list(organizationId: string, filters: Filters) {
    return withTenant(database, organizationId, async (tx) => {
      const rows = await decisions(tx, organizationId).list(filters);
      if (!rows) return null;
      let items = rows.slice(0, filters.limit).map(present);
      if (filters.review_status === 'APPROVED') {
        const summaries = await attemptSummaries(
          tx,
          organizationId,
          items.flatMap((row) => (row.action_id ? [row.action_id] : [])),
        );
        items = items.map((item) => ({
          ...item,
          ...((item.action_id ? summaries.get(item.action_id) : null) ?? {
            attempt_count: 0,
            last_http_status: null,
            last_error: null,
          }),
        }));
      }
      return { items, next_cursor: rows.length > filters.limit ? items.at(-1)!.decision_id : null };
    });
  }

  function review(context: AuditContext, id: string, input: Review) {
    return withTenant(database, context.organizationId, async (tx) => {
      const repository = decisions(tx, context.organizationId);
      // Only the transaction that changes a pending row may create work.
      const { count } = await repository.claim(id, context.actor, input);
      const row = await repository.find(id);
      if (!row) return { kind: 'missing' } as const;

      if (!count) {
        if (input.status === 'APPROVED' && row.reviewStatus === 'APPROVED') {
          return { kind: 'saved', status: 200, body: present(row) } as const;
        }
        return { kind: 'conflict', status: row.reviewStatus } as const;
      }

      if (input.status === 'REJECTED') {
        await recordDecisionEvent(tx, context, id, 'DECISION_REJECTED', { reason: input.reason });
        return { kind: 'saved', status: 200, body: present(row) } as const;
      }

      const action = await scheduleAction(tx, row);
      await recordDecisionEvent(tx, context, id, 'DECISION_APPROVED', {
        action_id: action.id,
        tracking_id: action.trackingId,
      });
      return { kind: 'saved', status: 202, body: present({ ...row, action }) } as const;
    });
  }

  return { create, list, detail, review };
}

export type DecisionService = ReturnType<typeof decisionService>;
