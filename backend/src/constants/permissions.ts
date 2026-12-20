import { Role } from '../generated/prisma/enums.js';
import type { SessionUser } from '../schemas/auth.schema.js';

export const PERMISSIONS = {
  PROFILE_READ: 'profile:read',
  PLATFORM_READ: 'platform:read',
  ORGANIZATIONS_MANAGE: 'organizations:manage',
  QUEUE_READ: 'queue:read',
  DASHBOARD_READ: 'dashboard:read',
  DECISION_READ: 'decision:read',
  HISTORY_READ: 'history:read',
  DECISION_APPROVE: 'decision:approve',
  DECISION_REJECT: 'decision:reject',
  FAILURE_READ: 'failure:read',
  HANDOFF_RETRY: 'handoff:retry',
  AUDIT_READ: 'audit:read',
  USERS_MANAGE: 'users:manage',
  WEBHOOK_MANAGE: 'webhook:manage',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const viewer = [
  PERMISSIONS.PROFILE_READ,
  PERMISSIONS.DASHBOARD_READ,
  PERMISSIONS.DECISION_READ,
  PERMISSIONS.HISTORY_READ,
];

const manager = [
  ...viewer,
  PERMISSIONS.DECISION_APPROVE,
  PERMISSIONS.DECISION_REJECT,
  PERMISSIONS.FAILURE_READ,
  PERMISSIONS.HANDOFF_RETRY,
  PERMISSIONS.AUDIT_READ,
];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  VIEWER: viewer,
  MANAGER: manager,
  ORG_ADMIN: [...manager, PERMISSIONS.USERS_MANAGE, PERMISSIONS.WEBHOOK_MANAGE],
  SUPER_ADMIN: [
    PERMISSIONS.PROFILE_READ,
    PERMISSIONS.PLATFORM_READ,
    PERMISSIONS.ORGANIZATIONS_MANAGE,
    PERMISSIONS.QUEUE_READ,
  ],
};

export function permissionsFor(
  user: Pick<SessionUser, 'role' | 'organization_id'>,
): readonly Permission[] {
  if (!Object.hasOwn(ROLE_PERMISSIONS, user.role)) return [];

  const validScope =
    user.role === Role.SUPER_ADMIN ? user.organization_id === null : Boolean(user.organization_id);

  return validScope ? ROLE_PERMISSIONS[user.role] : [];
}
