import { describe, expect, it } from 'vitest';
import { permissionsFor } from '../src/constants/permissions.js';
import type { Role } from '../src/generated/prisma/enums.js';

const viewer = ['profile:read', 'dashboard:read', 'decision:read', 'history:read'];
const manager = [
  ...viewer,
  'decision:approve',
  'decision:reject',
  'failure:read',
  'handoff:retry',
  'audit:read',
];

describe('role permissions', () => {
  it.each([
    ['VIEWER', 'alpha', viewer],
    ['MANAGER', 'alpha', manager],
    ['ORG_ADMIN', 'alpha', [...manager, 'users:manage', 'webhook:manage']],
    ['SUPER_ADMIN', null, ['profile:read', 'platform:read', 'organizations:manage', 'queue:read']],
    ['SUPER_ADMIN', 'alpha', []],
    ['MANAGER', null, []],
    ['UNKNOWN', 'alpha', []],
    ['constructor', 'alpha', []],
  ] as const)('checks %s with organization %s', (role, organization_id, expected) => {
    expect(permissionsFor({ role: role as Role, organization_id })).toEqual(expected);
  });
});
