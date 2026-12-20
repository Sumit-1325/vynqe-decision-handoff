import { expect, test, type Page } from '@playwright/test';

import { mockSession } from './sessionFixture';

test.beforeEach(async ({ page }) => {
  await mockSession(page);
});

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test('desktop dashboard supports keyboard review and persistent theme', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 980 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Review dashboard' })).toBeVisible();
  await expect(page).toHaveTitle(/dashboard · Vynqe/i);
  await page.evaluate(() => document.fonts.ready);
  await fits(page);
  await expect(page.getByRole('link', { name: 'Review', exact: true }).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/desktop.png', fullPage: true });
  const review = page.getByRole('link', { name: 'Review', exact: true }).first();
  await review.focus();
  await page.keyboard.press('Enter');
  const approve = page.getByRole('button', { name: 'Approve' });
  await expect(page).toHaveTitle('Decision details · Vynqe');
  await approve.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('C1001');
  await expect(dialog.getByText('Cancel')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByLabel('Close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(approve).toBeFocused();
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await fits(page);
  await page.getByText('View all').click();
  await page.getByText('Next').click();
  await expect(page.getByRole('cell', { name: 'C1005' })).toBeVisible();
  const input = page.getByRole('searchbox');
  await input.fill('C1001');
  await expect(page.getByRole('cell', { name: 'C1001' })).toBeVisible();
  await input.fill('a'.repeat(200));
  await page.getByText('Clear filters').click();
  await expect(input).toHaveValue('');
});

test('smallest phone and drawer support keyboard and wrapping', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  await page.evaluate(() => document.fonts.ready);
  await fits(page);
  await expect(page.getByRole('link', { name: 'Review', exact: true }).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/mobile.png', fullPage: true });
  const menu = page.getByRole('button', { name: 'Open navigation' });
  await menu.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Dashboard', { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await menu.click();
  await dialog.getByText('Recommendations').click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('link', { name: 'Review', exact: true }).first().click();
  await page.getByRole('button', { name: 'Reject' }).click();
  await dialog
    .getByRole('heading', { name: /Reject decision/ })
    .evaluate((el) => (el.textContent = 'D'.repeat(180)));
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await page.keyboard.press('Escape');
  await menu.click();
  await dialog.getByText('Sign out').click();
  await expect(page.getByText('Welcome back')).toBeVisible();
  await fits(page);
});

test('reflows at half the desktop CSS viewport and at 200% text zoom', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 490 });
  await page.goto('/');
  await expect(page.getByText('Review dashboard')).toBeVisible();
  await fits(page);
  await page.addStyleTag({ content: 'html {font-size:200%}' });
  await fits(page);
  await page.getByRole('link', { name: 'Review', exact: true }).first().click();
  await page.getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await fits(page);
});
