import type { RequestHandler } from 'express';

import type { PrismaClient } from '../generated/prisma/client.js';
import { authenticateIngestionKey } from '../services/ingestion-key.js';
import { hasIdentityOverride } from './authorize.js';
import { sendError } from './error-handler.js';

// Mount only on POST /decisions. This credential never creates a user session.
export function requireIngestionKey(database: PrismaClient): RequestHandler {
  return async (req, res, next) => {
    const organizationId = await authenticateIngestionKey(database, req.get('x-api-key'));
    if (!organizationId) {
      return sendError(res, 401, 'INVALID_API_KEY', 'Invalid ingestion key');
    }

    if (
      req.method !== 'POST' ||
      req.get('authorization') !== undefined ||
      hasIdentityOverride(req)
    ) {
      return sendError(res, 403, 'FORBIDDEN', 'Access denied');
    }

    res.locals.organizationId = organizationId;
    next();
  };
}
