import { z } from 'zod';
import { permissions } from '@/constants/permissions';

export const loginSchema = z.object({
  email: z.string().trim().max(254).pipe(z.email('Enter a valid email address.')),
  password: z.string().min(1, 'Enter your password.').max(1024),
});
export type Signup = Credentials & {
  name: string;
  organization_name: string;
  confirm_password: string;
};
export type Credentials = z.infer<typeof loginSchema>;

export const roleNames = {
  MANAGER: 'Manager',
  VIEWER: 'Viewer',
  ORG_ADMIN: 'Organization Admin',
  SUPER_ADMIN: 'Super Admin',
};

const profile = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.email(),
  role: z.enum(['MANAGER', 'ORG_ADMIN', 'VIEWER', 'SUPER_ADMIN']),
  organization_id: z.uuid().nullable(),
  organization_name: z.string().nullable(),
  permissions: z.array(z.enum(permissions)),
});
export type User = z.infer<typeof profile>;
const session = z.object({ access_token: z.string().min(1), user: profile });

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly requestId: string | null,
  ) {
    super('Request failed');
  }
}

export async function request(path: `/${string}`, init: RequestInit) {
  const response = await fetch('/api/v1' + path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  });
  if (!response.ok) throw new ApiError(response.status, response.headers.get('x-request-id'));
  return response;
}

export function unauthorized(error: unknown) {
  return error instanceof ApiError && error.status === 401;
}

export async function exchange(credentials?: Credentials | Signup) {
  const path = !credentials
    ? '/auth/refresh'
    : 'organization_name' in credentials
      ? '/auth/signup'
      : '/auth/login';
  const response = await request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials ?? {}),
  });
  return session.parse(await response.json());
}

export async function getProfile(token: string) {
  const response = await request('/me', { headers: { Authorization: 'Bearer ' + token } });
  return profile.parse(await response.json());
}

export function revoke() {
  return request('/auth/logout', { method: 'POST' });
}
