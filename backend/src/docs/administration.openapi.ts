const text = { type: 'string' };
const uuid = { type: 'string', format: 'uuid' };
const membership = { type: 'string', enum: ['VIEWER', 'MANAGER', 'ORG_ADMIN'] };
const status = { type: 'string', enum: ['ACTIVE', 'SUSPENDED'] };
const version = { type: 'integer', minimum: 0 };

function object(properties: Record<string, object>) {
  return {
    type: 'object',
    additionalProperties: false,
    properties,
    required: Object.keys(properties),
  };
}

const account = {
  name: { ...text, maxLength: 120 },
  email: { ...text, format: 'email' },
  password: { ...text, format: 'password', writeOnly: true, minLength: 8, maxLength: 1024 },
};
const timestamp = { type: 'string', format: 'date-time' };
const organization = object({ id: uuid, name: text, slug: text, status, created_at: timestamp });
const member = object({
  id: uuid,
  name: text,
  email: text,
  role: membership,
  active: { type: 'boolean' },
});
const webhook = object({
  alias: { ...text, nullable: true },
  version,
  created_at: { ...timestamp, nullable: true },
  allowed_aliases: { type: 'array', items: text },
});
const directory = (items: object) => object({ items: { type: 'array', items } });
const content = (schema: object) => ({ 'application/json': { schema } });
const success = (schema: object) => ({ description: 'Success', content: content(schema) });
const security = [{ bearer: [] }];
const errors = {
  401: { description: 'Invalid session' },
  403: { description: 'Insufficient permissions or identity override' },
  422: { description: 'Invalid input or destination' },
};

function read(summary: string, schema: object) {
  return { summary, security, responses: { 200: success(schema), ...errors } };
}

function write(summary: string, body: object, method: 'post' | 'put' | 'patch') {
  const patch = method === 'patch';
  return {
    summary,
    security,
    ...(patch ? { parameters: [{ name: 'id', in: 'path', required: true, schema: uuid }] } : {}),
    requestBody: { required: true, content: content(body) },
    responses: {
      [method === 'post' ? 201 : 200]: success(
        method === 'put' ? object({ version }) : object({ id: uuid }),
      ),
      ...errors,
      ...(patch ? { 404: { description: 'Resource unavailable' } } : {}),
      409: {
        description: 'Duplicate email or slug, last active administrator or stale webhook version',
      },
    },
  };
}

export const administrationPaths = {
  '/api/v1/organizations': {
    get: read('List organizations as a platform administrator', directory(organization)),
    post: write(
      'Provision an organization with its first administrator',
      object({ name: text, slug: text, admin: object(account) }),
      'post',
    ),
  },
  '/api/v1/organizations/{id}': {
    patch: write('Suspend or restore an organization', object({ status }), 'patch'),
  },
  '/api/v1/users': {
    get: read('List users in the current organization', directory(member)),
    post: write(
      'Create a tenant account',
      object({ ...account, membership_role: membership }),
      'post',
    ),
  },
  '/api/v1/users/{id}': {
    patch: write(
      'Change membership role or active status',
      {
        type: 'object',
        additionalProperties: false,
        minProperties: 1,
        properties: { membership_role: membership, active: { type: 'boolean' } },
      },
      'patch',
    ),
  },
  '/api/v1/webhook': {
    get: read('Read the current destination and allowed aliases', webhook),
    put: write(
      'Publish an approved alias using the current version',
      object({ alias: text, version }),
      'put',
    ),
  },
};
