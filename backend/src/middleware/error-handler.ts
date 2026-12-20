import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
import type { Logger } from 'pino';
import { z } from 'zod';

import { MissingDestination } from '../repositories/action.repository.js';

const unavailableCodes = new Set([
  'P1000',
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
  'P2028',
  'P2037',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  '57P01',
  '57P03',
  '53300',
]);

// Raw Prisma queries report a driver failure under P2010, which also covers SQL errors.
const unavailableDriver = z.object({
  meta: z.object({
    driverAdapterError: z.object({
      cause: z.object({
        kind: z.enum([
          'DatabaseNotReachable',
          'ConnectionClosed',
          'SocketTimeout',
          'TooManyConnections',
        ]),
      }),
    }),
  }),
});

function storageUnavailable(error: unknown): boolean {
  if (error instanceof MissingDestination) return true;
  if (!error || typeof error !== 'object') return false;
  if ('code' in error && unavailableCodes.has(String(error.code))) return true;
  if ('meta' in error && unavailableDriver.safeParse(error).success) return true;
  if (
    'meta' in error &&
    error.meta &&
    typeof error.meta === 'object' &&
    'code' in error.meta &&
    unavailableCodes.has(String(error.meta.code))
  )
    return true;
  return 'cause' in error && error.cause !== error && storageUnavailable(error.cause);
}

export function sendError(res: Response, status: number, code: string, message: string) {
  res.status(status).json({
    code,
    message,
    request_id: res.get('X-Request-ID'),
  });
}

export const routeNotFound: RequestHandler = (_req, res) => {
  sendError(res, 404, 'NOT_FOUND', 'Route unavailable');
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _req, res, next) => {
    if (res.headersSent) {
      return next(error);
    }

    if (error && typeof error === 'object' && 'type' in error) {
      switch (error.type) {
        case 'entity.parse.failed':
          return sendError(res, 400, 'INVALID_JSON', 'Malformed JSON');

        case 'entity.too.large':
          return sendError(res, 413, 'BODY_TOO_LARGE', 'Request too large');
      }
    }

    if (error instanceof z.ZodError) {
      res.status(422).json({
        code: 'VALIDATION_ERROR',
        message: 'Check the supplied fields',
        request_id: res.get('X-Request-ID'),
        fields: error.issues.map((issue) => ({
          field: issue.path.join('.') || 'request',
          message: issue.message,
        })),
      });
      return;
    }

    if (storageUnavailable(error)) {
      logger.error({ request_id: res.get('X-Request-ID') }, 'Storage unavailable');
      return sendError(
        res,
        503,
        'SERVICE_UNAVAILABLE',
        'Unable to confirm the result. Check the current state before retrying.',
      );
    }

    logger.error({ request_id: res.get('X-Request-ID') }, 'Unexpected error');
    sendError(res, 500, 'INTERNAL_ERROR', 'Unexpected error');
  };
}
