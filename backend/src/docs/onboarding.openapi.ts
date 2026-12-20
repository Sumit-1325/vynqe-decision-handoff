import { sessionResponse } from './auth.openapi.js';

const uuid = { type: 'string', format: 'uuid' };
const email = { type: 'string', format: 'email', maxLength: 254 };
const name = { type: 'string', minLength: 1, maxLength: 120 };
const password = {
  type: 'string',
  format: 'password',
  writeOnly: true,
  minLength: 8,
  maxLength: 1024,
};
const account = { name, password, confirm_password: password };
const role = { type: 'string', enum: ['MANAGER', 'VIEWER'] };

function object(properties: Record<string, unknown>) {
  return {
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  };
}

function json(properties: Record<string, unknown>) {
  return { content: { 'application/json': { schema: object(properties) } } };
}

const errors = {
  403: { description: 'Invalid origin, identity override or insufficient permission' },
  409: { description: 'Email registered or invitation pending' },
  422: { description: 'Invalid fields or passwords do not match' },
  429: { description: 'Registration limit reached' },
  503: { description: 'Storage or local invitation delivery unavailable' },
};
const missing = { description: 'Invalid, expired, used or revoked invitation' };
const admin = { security: [{ bearer: [] }] };
const secured = { ...errors, 401: { description: 'Invalid session' } };
const parameters = [{ name: 'id', in: 'path', required: true, schema: uuid }];
const link = {
  description: 'Local development link shown once. Expires after 24 hours.',
  ...json({ id: uuid, invitation_url: { type: 'string', format: 'uri' } }),
};

export const onboardingPaths = {
  '/api/v1/auth/signup': {
    post: {
      summary: 'Create a new organization and sign in as its first administrator',
      description:
        'Requires the configured Origin. Use matching passwords with at least 8 non-padding characters.',
      requestBody: { required: true, ...json({ ...account, email, organization_name: name }) },
      responses: {
        201: sessionResponse,
        ...errors,
        401: { description: 'Account created, sign in separately' },
      },
    },
  },
  '/api/v1/invitations': {
    get: {
      ...admin,
      summary: 'List pending invitations in your organization',
      responses: {
        200: {
          description: 'Unexpired invitations without tokens',
          ...json({
            items: {
              type: 'array',
              items: object({
                id: uuid,
                email,
                membership_role: role,
                expires_at: { type: 'string', format: 'date-time' },
              }),
            },
          }),
        },
        ...secured,
      },
    },
    post: {
      ...admin,
      summary: 'Invite a Manager or Viewer locally',
      requestBody: { required: true, ...json({ email, membership_role: role }) },
      responses: { 201: link, ...secured },
    },
  },
  '/api/v1/invitations/accept': {
    post: {
      summary: 'Join with a single-use token, then sign in',
      description:
        'Requires the configured Origin. The token is the fragment following # in the invitation link.',
      requestBody: {
        required: true,
        ...json({
          ...account,
          token: { type: 'string', writeOnly: true, pattern: '^[A-Za-z0-9_-]{43}$' },
        }),
      },
      responses: {
        201: { description: 'Member created', ...json({ id: uuid }) },
        404: missing,
        ...errors,
      },
    },
  },
  '/api/v1/invitations/{id}/resend': {
    post: {
      ...admin,
      parameters,
      summary: 'Invalidate the old link and issue a replacement locally',
      responses: { 200: link, 404: missing, ...secured },
    },
  },
  '/api/v1/invitations/{id}': {
    delete: {
      ...admin,
      parameters,
      summary: 'Revoke a pending invitation',
      responses: { 204: { description: 'Revoked' }, 404: missing, ...secured },
    },
  },
};
