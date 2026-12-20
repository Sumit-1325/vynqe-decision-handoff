import type { RequestHandler } from 'express';
import { z } from 'zod';
import { sendError } from '../middleware/error-handler.js';
import type { actionService } from '../services/action.service.js';

export function retryController(retry: ReturnType<typeof actionService>): RequestHandler {
  return async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    z.strictObject({}).parse(req.body ?? {});
    const requestId = res.get('X-Request-ID')!;
    const result = await retry(
      { organizationId: res.locals.organizationId, actor: res.locals.user.id, requestId },
      id,
    );
    if (result.kind === 'missing') return sendError(res, 404, 'NOT_FOUND', 'Action not found');
    if (result.kind === 'conflict') {
      res.status(409).json({
        code: 'RETRY_UNAVAILABLE',
        message: 'Only confirmed failures can be retried',
        status: result.status,
        request_id: requestId,
      });
      return;
    }
    res.status(202).json(result.body);
  };
}
