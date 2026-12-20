import type { RequestHandler, Response } from 'express';
import { sendError } from '../middleware/error-handler.js';
import {
  createMember,
  editMember,
  createOrganization,
  editOrganization,
  resourceId,
  updateWebhook,
} from '../schemas/administration.schema.js';
import type { administrationService } from '../services/administration.service.js';

export function context(res: Response) {
  return {
    actor: res.locals.user.id as string,
    organizationId: res.locals.organizationId as string,
    requestId: res.get('X-Request-ID')!,
  };
}

function respond(res: Response, result: string, status = 200) {
  switch (result) {
    case 'missing':
      return sendError(res, 404, 'NOT_FOUND', 'Resource not found');
    case 'forbidden':
      return sendError(res, 403, 'FORBIDDEN', 'Access denied');
    case 'duplicate':
      return sendError(res, 409, 'DUPLICATE', 'Email or slug already in use');
    case 'last_admin':
      return sendError(
        res,
        409,
        'LAST_ADMIN',
        'Keep at least one active organization administrator',
      );
    case 'stale':
      return sendError(res, 409, 'STALE_VERSION', 'Refresh the destination before publishing');
    case 'invalid_alias':
      return sendError(res, 422, 'INVALID_ALIAS', 'Choose an approved destination');
    default:
      if (/^\d+$/.test(result)) res.status(status).json({ version: Number(result) });
      else res.status(status).json({ id: resourceId.parse(result) });
  }
}

export function administrationController(service: ReturnType<typeof administrationService>) {
  const organizations: RequestHandler = async (_req, res) => {
    res.json({ items: await service.organizations(context(res).actor) });
  };

  const provision: RequestHandler = async (req, res) => {
    const input = createOrganization.parse(req.body);
    respond(res, await service.provision(context(res), input), 201);
  };

  const setStatus: RequestHandler = async (req, res) => {
    const { status } = editOrganization.parse(req.body);
    respond(res, await service.setStatus(context(res), resourceId.parse(req.params.id), status));
  };

  const users: RequestHandler = async (_req, res) => {
    res.json({ items: await service.users(context(res).organizationId) });
  };

  const createUser: RequestHandler = async (req, res) => {
    respond(res, await service.createUser(context(res), createMember.parse(req.body)), 201);
  };

  const updateUser: RequestHandler = async (req, res) => {
    const input = editMember.parse(req.body);
    respond(res, await service.updateUser(context(res), resourceId.parse(req.params.id), input));
  };

  const webhook: RequestHandler = async (_req, res) => {
    res.json(await service.webhook(context(res).organizationId));
  };

  const publish: RequestHandler = async (req, res) => {
    respond(res, await service.publish(context(res), updateWebhook.parse(req.body)));
  };

  return { organizations, provision, setStatus, users, createUser, updateUser, webhook, publish };
}
