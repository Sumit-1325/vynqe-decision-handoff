import { randomUUID } from 'node:crypto';

import type { RequestHandler } from 'express';
import type { Logger } from 'pino';

export function requestLogger(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const requestId = randomUUID();

    res.set('X-Request-ID', requestId);

    res.once('finish', () => {
      logger.info(
        { request_id: requestId, method: req.method, status: res.statusCode },
        'Request finished',
      );
    });

    next();
  };
}
