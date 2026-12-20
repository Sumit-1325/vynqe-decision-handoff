import type { Request, RequestHandler } from 'express';

import { permissionsFor, type Permission } from '../constants/permissions.js';
import type { SessionUser } from '../schemas/auth.schema.js';
import { sendError } from './error-handler.js';

const identityFields = new Set([
  'organization',
  'organizationid',
  'org',
  'orgid',
  'tenant',
  'tenantid',
  'actor',
  'actorid',
  'reviewerid',
  'userid',
  'userrole',
  'role',
  'roles',
  'permissions',
]);

export function hasIdentityOverride(req: Request) {
  const fields = [
    ...Object.keys(req.headers)
      .filter((name) => name.startsWith('x-'))
      .map((name) => name.slice(2)),
    ...Object.keys(req.query),
    ...Object.keys(req.body ?? {}),
  ];

  return fields.some((name) => identityFields.has(name.replace(/[-_]/g, '').toLowerCase()));
}

export function authorize(permission: Permission, ...alternatives: Permission[]): RequestHandler {
  return (req, res, next) => {
    const user: SessionUser | undefined = res.locals.user;
    if (!user) return sendError(res, 401, 'INVALID_SESSION', 'Sign in again');

    if (
      req.get('x-api-key') !== undefined ||
      hasIdentityOverride(req) ||
      ![permission, ...alternatives].some((required) => permissionsFor(user).includes(required))
    ) {
      return sendError(res, 403, 'FORBIDDEN', 'Access denied');
    }

    res.locals.organizationId = user.organization_id;
    next();
  };
}
