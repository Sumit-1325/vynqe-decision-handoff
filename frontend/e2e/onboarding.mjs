import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from '@playwright/test';

export async function runOnboarding({ port, sandbox, password }) {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--host-resolver-rules=MAP localhost:8080 127.0.0.1:' + port],
  });
  const email = 'manager-' + randomUUID() + '@example.test';

  async function open(path, colorScheme, width) {
    const page = await browser.newPage({
      baseURL: 'http://localhost:8080',
      colorScheme,
      viewport: { width, height: 820 },
    });
    page.setDefaultTimeout(60000);
    const response = await page.goto(path);
    assert.equal(response.headers()['x-release-sandbox'], sandbox);
    await page.locator('html[data-theme="' + colorScheme + '"]').waitFor();
    return page;
  }
  async function fillProfile(page, name) {
    await page.getByLabel('Full name').fill(name);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm password', { exact: true }).fill(password);
    assert.equal(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth,
      ),
      true,
    );
  }
  async function signIn(page) {
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/dashboard');
    await page.getByText('No pending recommendations').waitFor();
  }
  try {
    const admin = await open('/login', 'light', 1440);
    await admin.getByRole('link', { name: 'Create an account' }).click();
    await fillProfile(admin, 'New owner');
    await admin.getByLabel('Email address').fill('owner-' + randomUUID() + '@example.test');
    await admin.getByLabel('Organization name').fill('Orchard Retail');
    await admin.getByRole('button', { name: 'Create organization' }).click();
    await admin.waitForURL('**/dashboard');
    await admin.getByText(/0 awaiting review/).waitFor();
    await admin.getByText('No pending recommendations').waitFor();
    await admin.getByRole('link', { name: 'Users', exact: true }).click();
    await admin.getByRole('button', { name: 'Invite user' }).click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Email address').fill(email);
    await dialog.getByLabel('Role').selectOption('MANAGER');
    await dialog.getByRole('button', { name: 'Create invitation' }).click();
    const link = await admin.getByLabel('Local invitation link').inputValue();
    await admin.getByRole('button', { name: 'Resend', exact: true }).click();
    await admin.getByRole('button', { name: 'Replace link' }).click();
    await admin.waitForFunction(
      (previous) =>
        Array.from(globalThis.document.querySelectorAll('input[readonly]')).some(
          (input) => input.value !== previous,
        ),
      link,
    );
    const current = await admin.getByLabel('Local invitation link').inputValue();
    assert.ok(current !== link);
    await admin.close();

    const manager = await open(current, 'dark', 320);
    await fillProfile(manager, 'New manager');
    await manager.getByRole('button', { name: 'Join organization' }).click();
    await manager.waitForURL('**/login');
    await signIn(manager);
    await manager.getByRole('button', { name: 'Open navigation' }).click();
    const nav = manager.getByRole('dialog');
    await nav.getByRole('link', { name: 'Audit logs' }).waitFor();
    assert.equal(await nav.getByRole('link', { name: 'Users' }).count(), 0);
    await manager.keyboard.press('Escape');
    await manager.goto('/users');
    await manager.getByRole('heading', { name: 'Access denied' }).waitFor();
    await manager.goto('/profile');
    await manager.getByRole('main').getByText('Sign out', { exact: true }).click();
    await manager.getByText('Welcome back').waitFor();
    await signIn(manager);
    await manager.close();
  } finally {
    await browser.close();
  }
}
