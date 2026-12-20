import { expect, test, type Page } from '@playwright/test';
import { manager, mockSession } from './sessionFixture';
import type { User } from '../api/auth.api';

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
  permissions: ['organizations:manage', 'profile:read', 'platform:read'],
};
const account = { name: 'Ria Shah', email: 'ria@sample.test', password: 'example password' };

async function fillAccount(page: Page) {
  await page.getByLabel('Full name').fill(account.name);
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Initial password').fill(account.password);
}

test('platform creates an organization on mobile and confirms suspension', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await mockSession(page, platform);
  const row = {
    id: manager.id,
    name: 'Sample Retail',
    slug: 'sample',
    created_at: '2026-12-20T00:00:00Z',
    status: 'ACTIVE',
  };
  let created = false;
  await page.route('**/api/v1/organizations', (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toEqual({
        name: row.name,
        slug: row.slug,
        admin: account,
      });
      created = true;
      return route.fulfill({ status: 201, json: { id: row.id } });
    }
    return route.fulfill({ json: { items: created ? [row] : [] } });
  });
  await page.route('**/api/v1/organizations/' + row.id, (route) => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().postDataJSON()).toEqual({ status: 'SUSPENDED' });
    row.status = 'SUSPENDED';
    return route.fulfill({ json: { id: row.id } });
  });
  await page.goto('/organizations');
  await page.getByRole('button', { name: 'Add organization' }).click();
  await page.getByLabel('Organization name').fill(row.name);
  await page.getByLabel('Slug').fill(row.slug);
  await fillAccount(page);
  await page.getByRole('button', { name: 'Create organization' }).click();
  await page.getByRole('button', { name: 'Suspend', exact: true }).click();
  expect(row.status).toBe('ACTIVE');
  await page.getByRole('button', { name: 'Suspend organization' }).click();
  await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible();
});

test('organization admin creates a viewer and sees last admin conflict', async ({ page }) => {
  await mockSession(page, admin);
  const rows = [
    {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: admin.role as string,
      active: true,
    },
  ];
  await page.route('**/api/v1/invitations', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/v1/users', (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toEqual({ ...account, membership_role: 'VIEWER' });
      rows.push({
        id: manager.organization_id!,
        name: account.name,
        email: account.email,
        role: 'VIEWER',
        active: true,
      });
      return route.fulfill({ status: 201, json: {} });
    }
    return route.fulfill({ json: { items: rows } });
  });
  await page.route('**/api/v1/users/' + admin.id, (route) => {
    expect(route.request().postDataJSON()).toEqual({ active: false });
    return route.fulfill({ status: 409 });
  });
  await page.goto('/users');
  await page.getByRole('button', { name: 'Add user' }).click();
  await fillAccount(page);
  await expect(page.getByRole('option', { name: 'Super Admin' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('table').getByText(account.email)).toBeVisible();
  await page.getByRole('row').filter({ hasText: admin.email }).getByText('Edit access').click();
  await page.getByRole('dialog').getByRole('combobox', { name: 'Access' }).selectOption('no');
  await page.getByRole('button', { name: 'Save access' }).click();
  await expect(page.getByRole('alert')).toContainText('at least one active');
});

test('webhook offers only approved aliases and sends the displayed version', async ({ page }) => {
  await mockSession(page, admin);
  let version = 1;
  await page.route('**/api/v1/webhook', (route) => {
    if (route.request().method() === 'PUT') {
      expect(route.request().postDataJSON()).toEqual({ alias: 'local', version: 1 });
      version++;
      return route.fulfill({ json: { version } });
    }
    return route.fulfill({
      json: { alias: 'local', version, created_at: null, allowed_aliases: ['local'] },
    });
  });
  await page.goto('/webhook');
  await page.getByRole('button', { name: 'Publish version' }).click();
  await expect(page.getByRole('option')).toHaveCount(1);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Publish destination' }).click();
  await expect(page.getByText('2', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('2', { exact: true })).toBeVisible();
});
