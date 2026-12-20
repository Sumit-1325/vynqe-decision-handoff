import { test, expect } from '@playwright/test';
import { manager, mockSession } from './sessionFixture';
import type { User } from '../api/auth.api';

const viewer: User = {
  ...manager,
  role: 'VIEWER',
  permissions: ['profile:read', 'dashboard:read', 'decision:read', 'history:read'],
};
const admin: User = {
  ...manager,
  role: 'ORG_ADMIN',
  permissions: [...manager.permissions, 'users:manage', 'webhook:manage'],
};
const platform: User = {
  ...manager,
  role: 'SUPER_ADMIN',
  organization_id: null,
  organization_name: null,
  permissions: ['profile:read', 'platform:read', 'queue:read', 'organizations:manage'],
};

for (const [user, visible, blocked] of [
  [manager, 'Audit logs', '/users'],
  [viewer, 'Handoff history', '/handoffs?extra=1&status=HANDOFF_FAILED'],
  [admin, 'Webhook settings', '/queue'],
  [platform, 'Organizations', '/decisions/secret'],
] as const) {
  test(user.role + ' filters navigation and denies direct links', async ({ page }) => {
    await mockSession(page, user);
    await page.goto('/dashboard');
    const nav = page.getByRole('navigation');
    await expect(nav.getByText(visible)).toBeVisible();
    await expect(nav.getByText('API Keys')).toHaveCount(0);
    if (user === viewer) {
      await expect(page.getByRole('link', { name: 'View', exact: true }).first()).toBeVisible();
      await expect(
        page.getByText('Failed handoffs', { exact: true }).filter({ visible: true }),
      ).toHaveCount(1);
      await expect(nav.getByText('Failed handoffs')).toHaveCount(0);
    }
    if (user === platform) await expect(page.getByText('C1001')).toHaveCount(0);
    await page.goto(blocked);
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
    await page.goto('/missing');
    await expect(page.getByText('Page not found')).toBeVisible();
    await page.getByText('Back to dashboard').click();
    await expect(page).toHaveURL(/dashboard$/);
  });
}

test('holds deep links until verified, clears cached data and blocks Back after logout', async ({
  page,
}) => {
  const session = await mockSession(page);
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/me', async (route) => {
    await wait;
    await route.fallback();
  });
  await page.goto('/profile');
  await expect(page.getByText('Checking session…')).toBeVisible();
  await expect(page.getByText(manager.email)).toHaveCount(0);
  release();
  await expect(page.getByText(manager.email)).toBeVisible();
  expect(session.rotations()).toBe(1);
  await page.evaluate(async () => {
    const path = '/src/app/queryClient.ts';
    const { client } = await import(path);
    client.setQueryData(['private'], 'private');
  });
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await page.getByText('Sign out', { exact: true }).first().click();
  await expect(page.getByText('Welcome back')).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Welcome back')).toBeVisible();
  expect(
    await page.evaluate(async () => {
      const path = '/src/app/queryClient.ts';
      const { client } = await import(path);
      return [
        client.getQueryCache().getAll().length,
        Object.keys(localStorage),
        Object.keys(sessionStorage),
      ];
    }),
  ).toEqual([0, ['theme'], []]);
});

test('an expired cookie leads to email and password login and restores a deep link', async ({
  page,
}) => {
  const session = await mockSession(page);
  session.expire();
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Enter your password.')).toBeVisible();
  await page.getByLabel('Email address').fill(manager.email);
  await page.getByLabel('Password').fill('fixture password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(manager.email)).toBeVisible();
  await page.reload();
  await expect(page.getByText(manager.email)).toBeVisible();
  expect(session.rotations()).toBe(2);
});

test('simultaneous 401 responses share renewal and each read retries once', async ({ page }) => {
  const session = await mockSession(page);
  await page.goto('/profile');
  await expect(page.getByText(manager.email)).toBeVisible();
  let calls = 0;
  await page.route('**/api/v1/probe', (route) => {
    calls++;
    return route.fulfill({
      status: route.request().headers().authorization === 'Bearer test-2' ? 200 : 401,
    });
  });
  const results = await page.evaluate(async () => {
    const path = '/src/api/session.ts';
    const { authorized } = await import(path);
    const read = async () => (await authorized('/probe', new AbortController().signal)).status;
    return Promise.all([read(), read()]);
  });
  expect(results).toEqual([200, 200]);
  expect(calls).toBe(4);
  expect(session.rotations()).toBe(2);
  await page.evaluate(async () => {
    const path = '/src/api/session.ts';
    const { authorized } = await import(path);
    await authorized('/probe', new AbortController().signal);
  });
  expect(calls).toBe(5);
});

test('a second 401 stops retries and clears the workspace', async ({ page }) => {
  const session = await mockSession(page);
  await page.goto('/profile');
  await expect(page.getByText(manager.email)).toBeVisible();
  let calls = 0;
  await page.route('**/api/v1/probe', (route) => {
    calls++;
    return route.fulfill({ status: 401 });
  });
  await page.evaluate(async () => {
    const path = '/src/api/session.ts';
    const { authorized } = await import(path);
    await authorized('/probe', new AbortController().signal).catch(() => null);
  });
  await expect(page.getByText('Welcome back')).toBeVisible();
  expect(calls).toBe(2);
  expect(session.rotations()).toBe(2);
});

test('a failed logout hides the workspace immediately and permits retry', async ({ page }) => {
  await mockSession(page);
  await page.goto('/profile');
  await expect(page.getByText(manager.email)).toBeVisible();
  await page.route('**/api/v1/auth/logout', (route) => route.abort(), { times: 1 });
  await page.getByRole('main').getByText('Sign out').click();
  await expect(page.getByText(manager.email)).toHaveCount(0);
  await expect(page.getByText(/Could not confirm sign-out/)).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('Welcome back')).toBeVisible();
});
