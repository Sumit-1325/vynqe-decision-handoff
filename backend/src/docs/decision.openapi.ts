import { eventTypes } from '../schemas/audit.schema.js';
import { HandoffStatus, RejectionReason, ReviewStatus } from '../generated/prisma/enums.js';

const text = { type: 'string', minLength: 1, pattern: '\\S' };
const uuid = { type: 'string', format: 'uuid' };
const time = { type: 'string', format: 'date-time' };
const review = { type: 'string', enum: Object.values(ReviewStatus) };
const handoff = { type: 'string', enum: Object.values(HandoffStatus) };
const reason = { type: 'string', enum: Object.values(RejectionReason) };
const reference = (name: string) => ({ $ref: '#/components/schemas/' + name });

const input = {
  customer_ref: text,
  decision: text,
  reason_codes: { type: 'array', minItems: 1, items: text },
  recommended_action: text,
  approval_required: { type: 'boolean', enum: [true], default: true },
};
const created = {
  decision_id: uuid,
  status: review,
  created_at: time,
  contract_version: { type: 'string', example: '1.0' },
};

const activity = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      id: text,
      event: text,
      actor: text,
      occurred_at: time,
      decision_id: { ...uuid, nullable: true },
      tracking_id: { ...uuid, nullable: true },
      cycle: { type: 'integer' },
      attempt: { type: 'integer' },
      finished_at: { ...time, nullable: true },
      http_status: { type: 'integer', nullable: true },
      error_class: { type: 'string', nullable: true },
      next_retry_at: { ...time, nullable: true },
    },
  },
};
export const decisionSchemas = {
  AuditPage: {
    type: 'object',
    properties: { items: activity, next_cursor: { ...uuid, nullable: true } },
  },
  DecisionHistory: {
    type: 'object',
    properties: { decision_id: uuid, tracking_id: { ...uuid, nullable: true }, items: activity },
  },
  Recommendation: {
    type: 'object',
    additionalProperties: false,
    properties: input,
    required: ['customer_ref', 'decision', 'reason_codes', 'recommended_action'],
    example: {
      customer_ref: 'C1001',
      decision: 'nudge',
      reason_codes: ['ELIGIBLE_FOR_REACTIVATION'],
      recommended_action: 'SEND_REACTIVATION_MESSAGE',
      approval_required: true,
    },
  },
  CreatedDecision: { type: 'object', properties: created, required: Object.keys(created) },
  Decision: {
    type: 'object',
    properties: {
      ...input,
      ...created,
      reviewer_id: { ...uuid, nullable: true },
      reviewer_name: { type: 'string', nullable: true },
      reviewed_at: { ...time, nullable: true },
      rejection_reason: { ...reason, nullable: true },
      comment: { type: 'string', nullable: true },
      action_id: { ...uuid, nullable: true },
      tracking_id: { ...uuid, nullable: true },
      handoff_status: { ...handoff, nullable: true },
      receipt_id: { type: 'string', nullable: true },
      cycle: { type: 'integer', nullable: true },
      attempt_count: { type: 'integer' },
      last_http_status: { type: 'integer', nullable: true },
      last_error: { type: 'string', nullable: true },
      next_run_at: { ...time, nullable: true },
    },
  },
  DecisionPage: {
    type: 'object',
    properties: {
      items: { type: 'array', items: reference('Decision') },
      next_cursor: { ...uuid, nullable: true },
    },
  },
  Rejection: {
    type: 'object',
    additionalProperties: false,
    required: ['reason'],
    properties: {
      reason,
      comment: { type: 'string', description: 'Required and nonblank for OTHER' },
    },
  },
  DecisionError: {
    type: 'object',
    properties: {
      code: { type: 'string' },
      message: { type: 'string' },
      request_id: uuid,
      status: review,
      fields: {
        type: 'array',
        items: {
          type: 'object',
          properties: { field: { type: 'string' }, message: { type: 'string' } },
        },
      },
    },
  },
};

const json = (schema: object) => ({ 'application/json': { schema } });
const response = (description: string, name = 'DecisionError') => ({
  description,
  content: json(reference(name)),
});
const errors = {
  400: response('Malformed JSON'),
  401: response('Invalid credentials'),
  403: response('Permission denied or conflicting identity'),
  413: response('Request exceeds 64 KB'),
  422: response('Invalid fields or cursor'),
  500: response('Unexpected failure'),
  503: response('Storage unavailable. Verify the saved state before retrying.'),
};
const security = [{ bearer: [] }];
const parameters = [{ name: 'id', in: 'path', required: true, schema: uuid }];
const missing = response('Decision unavailable in this organization');
const reviewErrors = {
  ...errors,
  404: missing,
  409: response('Review already committed. Read the current status.'),
};
const base = '/api/v1/decisions';

export const selectionFields = {
  q: { ...text, description: 'Literal text search or a complete decision or tracking UUID' },
  action: { ...text, description: 'Exact recommended action' },
  from: {
    type: 'string',
    format: 'date',
    description: 'First UTC creation date, inclusive. Supply both dates for up to 31 days.',
  },
  to: { type: 'string', format: 'date', description: 'Last UTC creation date, inclusive' },
  review_status: review,
  handoff_status: handoff,
};

export const decisionPaths = {
  '/api/v1/audit': {
    get: {
      summary: 'Review organization events, newest first',
      security,
      parameters: [
        { name: 'cursor', in: 'query', schema: uuid },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
        },
        { name: 'event', in: 'query', schema: { type: 'string', enum: eventTypes } },
      ],
      responses: { 200: response('Audit events', 'AuditPage'), ...errors },
    },
  },
  [base + '/{id}/history']: {
    get: {
      summary: 'Read chronological activity and handoff attempts',
      security,
      parameters,
      responses: { 200: response('Decision activity', 'DecisionHistory'), 404: missing, ...errors },
    },
  },
  '/api/v1/actions/{id}/retry': {
    post: {
      summary: 'Retry a confirmed failure on the same action',
      security,
      parameters,
      responses: {
        202: { description: 'A new dispatch cycle was committed' },
        ...errors,
        404: missing,
        409: response('Action is not eligible for retry'),
      },
    },
  },
  [base]: {
    post: {
      summary: 'Submit a recommendation for human review',
      security: [{ ingestionKey: [] }],
      requestBody: { required: true, content: json(reference('Recommendation')) },
      responses: { 201: response('Pending approval', 'CreatedDecision'), ...errors },
    },
    get: {
      summary: 'List decisions newest first',
      security,
      parameters: Object.entries({
        ...selectionFields,
        cursor: uuid,
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      }).map(([name, schema]) => ({ name, in: 'query', schema })),
      responses: { 200: response('Scoped page', 'DecisionPage'), ...errors },
    },
  },
  [base + '/{id}']: {
    get: {
      summary: 'Get the current review and handoff state',
      security,
      parameters,
      responses: { 200: response('Decision', 'Decision'), 404: missing, ...errors },
    },
  },
  [base + '/{id}/approve']: {
    post: {
      summary: 'Approve and schedule one handoff',
      security,
      parameters,
      requestBody: { content: json({ type: 'object', additionalProperties: false, example: {} }) },
      responses: {
        202: response('Approval committed for dispatch', 'Decision'),
        200: response('Existing approval with original IDs', 'Decision'),
        ...reviewErrors,
      },
    },
  },
  [base + '/{id}/reject']: {
    post: {
      summary: 'Reject without scheduling a handoff',
      security,
      parameters,
      requestBody: { required: true, content: json(reference('Rejection')) },
      responses: { 200: response('Rejection recorded', 'Decision'), ...reviewErrors },
    },
  },
};
