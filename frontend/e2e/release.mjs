import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

export async function runJourneys({ port, sandbox, password, approved, rejected, pending }) {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--host-resolver-rules=MAP localhost:8080 127.0.0.1:' + port],
  });

  async function signIn(email) {
    const page = await browser.newPage({ baseURL: 'http://localhost:8080' });
    page.setDefaultTimeout(60000);
    const response = await page.goto('/login');
    assert.equal(response.headers()['x-release-sandbox'], sandbox);
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/dashboard');
    return page;
  }

  try {
    const manager = await signIn('manager@alpha.test');
    await manager.goto('/decisions/' + approved);
    await manager.getByRole('button', { name: 'Approve' }).click();
    await manager.getByText('Confirm approval').click();
    await manager.getByText(/delivery is unconfirmed/).waitFor();

    await manager.goto('/decisions/' + rejected);
    await manager.getByRole('button', { name: 'Reject' }).click();
    await manager.getByRole('combobox').selectOption('OTHER');
    await manager.getByRole('textbox').fill('Already contacted');
    await manager.getByText('Confirm rejection').click();
    await manager.getByText('Rejection saved.').waitFor();

    await manager.goto('/profile');
    await manager.getByRole('main').getByText('Sign out', { exact: true }).click();
    await manager.getByText('Welcome back').waitFor();
    await manager.goBack();
    await manager.getByText('Welcome back').waitFor();
    assert.equal(await manager.getByText('Already contacted').count(), 0);
    await manager.close();

    const viewer = await signIn('viewer@alpha.test');
    await viewer.goto('/decisions/' + pending);
    await viewer.getByText('C1001', { exact: true }).first().waitFor();
    assert.equal(await viewer.getByRole('button', { name: /Approve|Reject/ }).count(), 0);
    await viewer.close();

    const admin = await signIn('admin@alpha.test');
    await admin.goto('/users');
    await admin.getByRole('table').getByText('manager@alpha.test').waitFor();
    await admin.close();

    const platform = await signIn('platform@vynqe.test');
    await platform.goto('/organizations');
    await platform.getByRole('table').getByText(/Alpha/).first().waitFor();
    await platform.close();
  } finally {
    await browser.close();
  }
}
