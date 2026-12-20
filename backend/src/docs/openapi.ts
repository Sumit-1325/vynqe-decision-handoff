import { onboardingPaths } from './onboarding.openapi.js';
import { administrationPaths } from './administration.openapi.js';
import { authPaths, components } from './auth.openapi.js';
import { decisionPaths, decisionSchemas, selectionFields } from './decision.openapi.js';

function operation(summary: string, unavailable = false) {
  return {
    get: {
      summary,
      responses: {
        200: { description: 'Available' },
        ...(unavailable ? { 503: { description: 'Essential dependency unavailable' } } : {}),
      },
    },
  };
}

export const spec = {
  openapi: '3.0.3',
  info: { title: 'Vynqe decision handoff', version: '1.0.0' },
  components: {
    schemas: { ...components.schemas, ...decisionSchemas },
    securitySchemes: {
      ...components.securitySchemes,
      ingestionKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
    },
  },
  paths: {
    ...authPaths,
    ...onboardingPaths,
    ...administrationPaths,
    '/api/v1/queue': {
      get: {
        summary: 'Read aggregate BullMQ job counts and worker and publisher heartbeats',
        security: [{ bearer: [] }],
        responses: {
          200: {
            description:
              'Platform telemetry. When Redis cannot confirm metrics, available is false and counts, worker and publisher are null.',
            content: {
              'application/json': {
                example: {
                  available: true,
                  observed_at: '2026-12-20T08:00:00Z',
                  counts: { waiting: 0, active: 2, delayed: 1, paused: 0, failed: 0 },
                  worker: { state: 'running', last_seen: '2026-12-20T07:59:59Z' },
                  publisher: { state: 'stale', last_seen: '2026-12-20T07:59:30Z' },
                },
              },
            },
          },
          401: { description: 'Sign in required' },
          403: { description: 'Platform permission required' },
        },
      },
    },
    '/api/v1/dashboard': {
      get: {
        summary:
          'Read filtered tenant totals and daily UTC volume, or platform organization counts',
        parameters: Object.entries(selectionFields).map(([name, schema]) => ({
          name,
          in: 'query',
          schema,
        })),
        security: [{ bearer: [] }],
        responses: {
          200: { description: 'Role-scoped dashboard with scope tenant or platform' },
          401: { description: 'Invalid session' },
          403: { description: 'Access denied' },
          422: { description: 'Invalid filter or date range' },
          503: { description: 'Storage unavailable' },
        },
      },
    },
    ...decisionPaths,
    '/health/live': operation('Check process liveness'),
    '/health/ready': operation('Check PostgreSQL availability and Redis health', true),
    '/openapi.json': operation('Read the OpenAPI specification'),
  },
};
