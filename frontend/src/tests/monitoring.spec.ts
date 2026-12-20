import { expect, test } from '@playwright/test';
import { manager, mockSession } from './sessionFixture';

test('dashboard selection follows a keyboard drill-down to failed handoffs', async ({ page }) => {
  await mockSession(page);
  await page.goto('/dashboard');
  await page.getByText('Date and action filters').click();
  await page.getByLabel('From (UTC)').fill('2026-12-13');
  const apply = page.getByRole('button', { name: 'Apply filters' });
  await apply.click();
  await expect(page.getByRole('alert')).toContainText('both dates');
  await page.getByLabel('To (UTC)').fill('2026-12-19');
  await page.getByLabel('Exact action').fill('SEND');
  await apply.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: /Decision totals.*2026-12-13/ })).toContainText(
    '198',
  );
  await page.getByText('Daily counts (UTC)').click();
  await expect(page.getByText('2026-12-19', { exact: true })).toBeVisible();
  const request = page.waitForRequest((req) =>
    req.url().includes('/api/v1/decisions?review_status=APPROVED'),
  );
  await page.getByRole('link', { name: /Failed handoffs.*approvals/ }).click();
  expect(Object.fromEntries(new URL((await request).url()).searchParams)).toEqual({
    from: '2026-12-13',
    to: '2026-12-19',
    action: 'SEND',
    review_status: 'APPROVED',
    handoff_status: 'HANDOFF_FAILED',
  });
  await expect(page.getByLabel('Exact action')).toHaveValue('SEND');
});

test('queue shows zero, stale heartbeat and unavailable metrics separately', async ({ page }) => {
  await mockSession(page, {
    ...manager,
    role: 'SUPER_ADMIN',
    organization_id: null,
    organization_name: null,
    permissions: ['platform:read', 'queue:read', 'profile:read'],
  });
  const now = '2026-12-20T12:00:00Z';
  let available = true;
  await page.route('**/api/v1/queue', (route) =>
    route.fulfill({
      json: {
        available,
        observed_at: now,
        counts: available ? { waiting: 0, active: 1, delayed: 3, failed: 0, paused: 0 } : null,
        worker: { state: 'stale', last_seen: now },
        publisher: { state: 'running', last_seen: now },
      },
    }),
  );
  await page.goto('/queue');
  await page.getByRole('button', { name: 'Pause updates' }).click();
  await expect(page.getByText('Waiting').locator('..')).toContainText('0');
  await expect(page.getByText('Stale heartbeat', { exact: true })).toBeVisible();
  available = false;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Queue data unavailable');
  await expect(page.getByText('Waiting')).toHaveCount(0);
  await expect(page.getByText('Stale heartbeat', { exact: true })).toHaveCount(0);
});
