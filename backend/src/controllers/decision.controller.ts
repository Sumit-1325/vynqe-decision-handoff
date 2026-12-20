import type { RequestHandler, Response } from 'express';
import { sendError } from '../middleware/error-handler.js';
import {
  approval,
  decisionId,
  filters,
  recommendation,
  rejection,
  type Review,
} from '../schemas/decision.schema.js';
import type { DecisionService } from '../services/decision.service.js';

function missing(res: Response) {
  return sendError(res, 404, 'NOT_FOUND', 'Decision not found');
}

function context(res: Response, actor: string) {
  return {
    actor,
    organizationId: res.locals.organizationId as string,
    requestId: res.get('X-Request-ID')!,
  };
}

export function decisionController(service: DecisionService) {
  const create: RequestHandler = async (req, res) => {
    const input = recommendation.parse(req.body);
    const result = await service.create(context(res, 'INGESTION'), input);
    res.status(201).json(result);
  };

  const list: RequestHandler = async (req, res) => {
    const page = await service.list(res.locals.organizationId, filters.parse(req.query));
    if (!page) return sendError(res, 422, 'INVALID_CURSOR', 'Invalid cursor');
    res.json(page);
  };

  const detail: RequestHandler = async (req, res) => {
    const { id } = decisionId.parse(req.params);
    const result = await service.detail(res.locals.organizationId, id);
    if (!result) return missing(res);
    res.json(result);
  };

  function review(parse: (body: unknown) => Review): RequestHandler {
    return async (req, res) => {
      const { id } = decisionId.parse(req.params);
      const input = parse(req.body);
      const result = await service.review(context(res, res.locals.user.id), id, input);
      if (result.kind === 'missing') return missing(res);
      if (result.kind === 'conflict') {
        res.status(409).json({
          code: 'ALREADY_REVIEWED',
          message: 'This decision has already been reviewed.',
          status: result.status,
          request_id: res.get('X-Request-ID'),
        });
        return;
      }
      res.status(result.status).json(result.body);
    };
  }

  const approve = review((body) => {
    approval.parse(body === undefined ? {} : body);
    return { status: 'APPROVED' };
  });
  const reject = review((body) => ({ status: 'REJECTED', ...rejection.parse(body) }));
  return { create, list, detail, approve, reject };
}
