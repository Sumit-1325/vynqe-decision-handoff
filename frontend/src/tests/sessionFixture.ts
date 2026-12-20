import type { Page } from '@playwright/test';
import type { User } from '../api/auth.api';

export const manager: User = {
  id: '18a11c85-12fe-485a-885e-c098767801ef',
  name: 'Riya Shah',
  email: 'manager@alpha.test',
  role: 'MANAGER',
  organization_id: '18a11c85-12fe-485a-885e-c098767801ea',
  organization_name: 'Alpha Retail',
  permissions: [
    'profile:read',
    'dashboard:read',
    'decision:read',
    'history:read',
    'failure:read',
    'audit:read',
    'decision:approve',
    'decision:reject',
    'handoff:retry',
  ],
};

export const sample = {
  decision_id: 'acab1001-12fe-485a-885e-c098767801ef',
  customer_ref: 'C1001',
  decision: 'nudge',
  recommended_action: 'SEND_REACTIVATION_MESSAGE',
  reason_codes: ['ELIGIBLE_FOR_REACTIVATION'],
  created_at: '2026-12-19T10:30:00Z',
  status: 'PENDING_APPROVAL',
  reviewed_at: null,
  reviewer_name: null,
  tracking_id: null,
  handoff_status: null,
  rejection_reason: null,
  comment: null,
};

export async function mockSession(page: Page, user = manager) {
  let active = true;
  let rotations = 0;

  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/logout')) {
      active = false;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/login')) active = true;
    if (!active) return route.fulfill({ status: 401 });
    if (path.endsWith('/me')) return route.fulfill({ json: user });
    if (path.endsWith('/dashboard')) {
      const daily = [12, 27, 19, 38, 25, 34, 43].map((count, i) => ({
        count,
        date: '2026-12-' + (13 + i),
      }));
      return route.fulfill({
        json:
          user.role === 'SUPER_ADMIN'
            ? { scope: 'platform', organizations: 2, active: 2, suspended: 0 }
            : { scope: 'tenant', daily, pending: 24, approved: 156, rejected: 18, failed: 5 },
      });
    }
    if (path.endsWith('/history'))
      return route.fulfill({
        json: {
          decision_id: sample.decision_id,
          tracking_id: null,
          items: [
            {
              id: 'created',
              event: 'DECISION_CREATED',
              actor: 'Ingestion',
              occurred_at: sample.created_at,
            },
          ],
        },
      });
    if (path.endsWith('/decisions')) {
      const params = new URL(route.request().url()).searchParams;
      const next = params.has('cursor');
      const row = next ? { ...sample, customer_ref: 'C1005' } : sample;
      return route.fulfill({
        json: {
          items: row.customer_ref.includes(params.get('q') ?? '') ? [row] : [],
          next_cursor: next ? null : sample.decision_id,
        },
      });
    }
    if (path.endsWith(sample.decision_id)) return route.fulfill({ json: sample });
    rotations++;
    return route.fulfill({ json: { user, access_token: 'test-' + rotations } });
  });
  return {
    rotations: () => rotations,
    expire: () => {
      active = false;
    },
  };
}
