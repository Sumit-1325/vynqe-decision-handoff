import { refreshCookie } from '../config/refresh-cookie.js';
import { PERMISSIONS } from '../constants/permissions.js';
import { Role } from '../generated/prisma/enums.js';

const invalidSession = { description: 'Session missing, expired or revoked' };
const originDenied = { description: 'Missing or unexpected Origin header' };

export const sessionResponse = {
  description: 'Access token, current user and an HttpOnly refresh cookie',
  content: {
    'application/json': {
      schema: {
        type: 'object',
        properties: {
          access_token: { type: 'string' },
          user: { $ref: '#/components/schemas/User' },
        },
      },
    },
  },
};

export const authPaths = {
  '/api/v1/auth/login': {
    post: {
      summary: 'Sign in from the configured workspace origin',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['email', 'password'],
              additionalProperties: false,
              properties: {
                email: { type: 'string', format: 'email' },
                password: { type: 'string', format: 'password', writeOnly: true },
              },
            },
          },
        },
      },
      responses: {
        200: sessionResponse,
        401: { description: 'Invalid credentials' },
        403: originDenied,
        422: { description: 'Invalid login fields' },
        429: { description: 'Login limit reached' },
      },
    },
  },
  '/api/v1/auth/refresh': {
    post: {
      summary: 'Replace the refresh cookie and access token once',
      security: [{ refreshCookie: [] }],
      responses: { 200: sessionResponse, 401: invalidSession, 403: originDenied },
    },
  },
  '/api/v1/auth/logout': {
    post: {
      summary: 'Revoke this session family and clear its cookie',
      security: [{ refreshCookie: [] }],
      responses: { 204: { description: 'Signed out' }, 403: originDenied },
    },
  },
  '/api/v1/me': {
    get: {
      summary: 'Get the current account and verified organization',
      security: [{ bearer: [] }],
      responses: {
        200: {
          description: 'Current user',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
        },
        401: invalidSession,
        403: { description: 'Access denied or conflicting identity supplied' },
      },
    },
  },
};

export const components = {
  securitySchemes: {
    bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    refreshCookie: {
      type: 'apiKey',
      in: 'cookie',
      name: refreshCookie(process.env.APP_ORIGIN).name,
    },
  },
  schemas: {
    User: {
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        name: { type: 'string' },
        email: { type: 'string', format: 'email' },
        role: { type: 'string', enum: Object.values(Role) },
        permissions: { type: 'array', items: { type: 'string', enum: Object.values(PERMISSIONS) } },
        organization_id: { type: 'string', format: 'uuid', nullable: true },
        organization_name: { type: 'string', nullable: true },
      },
    },
  },
};
