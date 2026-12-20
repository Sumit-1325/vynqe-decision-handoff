import { expect, test } from '@playwright/test';
import { manager, mockSession, sample } from './sessionFixture';

const failed = {
  ...sample,
  status: 'APPROVED',
  reviewer_name: manager.name,
  reviewed_at: sample.created_at,
  action_id: sample.decision_id,
  tracking_id: manager.id,
  handoff_status: 'HANDOFF_FAILED',
  cycle: 1,
  attempt_count: 5,
  last_http_status: 503,
};

test('failed shortcut shows approved handoffs, retry and persisted attempts after reload', async ({
  page,
}) => {
  await mockSession(page);
  await page.route('**/api/v1/decisions?*', (route) => {
    const filters = new URL(route.request().url()).searchParams;
    expect(filters.get('review_status')).toBe('APPROVED');
    expect(filters.get('handoff_status')).toBe('HANDOFF_FAILED');
    return route.fulfill({ json: { items: [failed], next_cursor: null } });
  });
  const path = '/decisions/' + sample.decision_id;
  await page.route('**/api/v1' + path, (route) => route.fulfill({ json: failed }));
  await page.route('**/api/v1' + path + '/history', (route) =>
    route.fulfill({
      json: {
        decision_id: failed.decision_id,
        tracking_id: failed.tracking_id,
        items: [
          {
            id: 'attempt-1-5',
            actor: 'Worker',
            event: 'HANDOFF_ATTEMPT',
            cycle: 1,
            attempt: 5,
            http_status: 503,
            occurred_at: sample.created_at,
          },
        ],
      },
    }),
  );
  await page.goto('/handoffs?status=HANDOFF_FAILED');
  const table = page.getByRole('table', { name: 'Failed handoffs' });
  await expect(table.getByText('HTTP 503')).toBeVisible();
  await expect(table.getByRole('button', { name: 'Retry handoff' })).toBeVisible();
  await table.getByText('View').click();
  await expect(page.getByText(/Attempt 5/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Attempt 5.*Worker.*503/)).toBeVisible();
  await expect(page.getByText(/UTC/).first()).toBeVisible();
});

test('viewer can inspect handoffs and cannot retry or open audit', async ({ page }) => {
  await mockSession(page, {
    ...manager,
    role: 'VIEWER',
    permissions: ['history:read', 'decision:read', 'profile:read'],
  });
  await page.route('**/api/v1/decisions?*', (route) =>
    route.fulfill({ json: { items: [failed], next_cursor: null } }),
  );
  await page.goto('/handoffs');
  await expect(page.getByRole('table').getByText(failed.tracking_id)).toBeVisible();
  await expect(page.getByText('Retry handoff')).toHaveCount(0);
  await page.goto('/audit');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
});

test('audit pagination keeps the selected event and links to the decision', async ({ page }) => {
  await mockSession(page);
  await page.route('**/api/v1/audit*', (route) => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    return route.fulfill({
      json: {
        items: [
          {
            actor: cursor ? 'Second manager' : 'First manager',
            id: manager.id,
            event: 'MANUAL_RETRY',
            occurred_at: sample.created_at,
            tracking_id: manager.id,
            decision_id: sample.decision_id,
          },
        ],
        next_cursor: cursor ? null : manager.id,
      },
    });
  });
  await page.goto('/audit');
  await page.getByRole('combobox').selectOption('MANUAL_RETRY');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/event=MANUAL_RETRY&cursor=/);
  await expect(page.getByRole('table').getByText('Second manager')).toBeVisible();
  await page.getByRole('table').getByRole('link').click();
  await expect(page.getByText('Activity timeline')).toBeVisible();
});
