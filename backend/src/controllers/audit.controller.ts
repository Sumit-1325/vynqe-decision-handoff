import type { RequestHandler } from 'express';
import { sendError } from '../middleware/error-handler.js';
import { auditFilters } from '../schemas/audit.schema.js';
import { decisionId } from '../schemas/decision.schema.js';
import type { auditService } from '../services/audit.service.js';

export function auditController(service: ReturnType<typeof auditService>) {
  const list: RequestHandler = async (req, res) => {
    const page = await service.list(res.locals.organizationId, auditFilters.parse(req.query));
    if (!page) return sendError(res, 422, 'INVALID_CURSOR', 'Invalid cursor');
    res.json(page);
  };

  const history: RequestHandler = async (req, res) => {
    const { id } = decisionId.parse(req.params);
    const result = await service.history(res.locals.organizationId, id);
    if (!result) return sendError(res, 404, 'NOT_FOUND', 'Decision not found');
    res.json(result);
  };

  return { list, history };
}
