// The server assigns permissions. Unknown capabilities grant no access.
export const permissions = [
  'profile:read',
  'dashboard:read',
  'decision:read',
  'decision:approve',
  'decision:reject',
  'history:read',
  'failure:read',
  'handoff:retry',
  'audit:read',
  'users:manage',
  'webhook:manage',
  'organizations:manage',
  'queue:read',
  'platform:read',
] as const;
export type Permission = (typeof permissions)[number];
