import { dashboardFilters } from '../schemas/decision.schema.js';
import type { RequestHandler } from 'express';
import { sendError } from '../middleware/error-handler.js';
import type { dashboardService } from '../services/dashboard.service.js';

export function dashboardController(load: ReturnType<typeof dashboardService>): RequestHandler {
  return async (req, res) => {
    const result = await load(res.locals.user, dashboardFilters.parse(req.query));
    if (!result) return sendError(res, 403, 'FORBIDDEN', 'Access denied');
    res.json(result);
  };
}
