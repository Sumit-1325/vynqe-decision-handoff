import { test, expect } from '@playwright/test';
import { mockSession, sample, manager } from './sessionFixture';

const path = '/decisions/' + sample.decision_id;
const approved = {
  ...sample,
  status: 'APPROVED',
  reviewed_at: sample.created_at,
  reviewer_name: 'Manager',
  tracking_id: sample.decision_id,
  handoff_status: 'PENDING_DISPATCH',
};

test('requires a reason and a trimmed comment for Other, then shows saved rejection', async ({
  page,
}) => {
  await mockSession(page);
  await page.route('**/reject', (route) => {
    expect(route.request().postDataJSON()).toEqual({ reason: 'OTHER', comment: 'Contacted' });
    return route.fulfill({
      json: {
        ...sample,
        status: 'REJECTED',
        reviewer_name: 'Manager',
        reviewed_at: sample.created_at,
        comment: 'Contacted',
        rejection_reason: 'OTHER',
      },
    });
  });
  await page.goto(path + '?q=C1001');
  await page.getByRole('button', { name: 'Reject' }).click();
  const confirm = page.getByText('Confirm rejection');
  await confirm.click();
  await expect(page.getByRole('alert')).toContainText('Select a rejection reason');
  await page.getByRole('combobox').selectOption('OTHER');
  await confirm.click();
  await expect(page.getByRole('alert')).toContainText('comment');
  await page.getByRole('textbox').fill('  Contacted ');
  await confirm.click();
  await expect(page.getByLabel('Decision progress')).toContainText('Skipped');
  await expect(page.getByText('Rejection saved.')).toBeVisible();
  await expect(page.getByText('Contacted', { exact: true })).toBeVisible();
  await page.getByRole('main').getByText('Recommendations').click();
  await expect(page.getByRole('searchbox')).toHaveValue('C1001');
});

for (const outcome of ['conflict', 'lost', 'success']) {
  test('approval handles ' + outcome + ' without replay', async ({ page }) => {
    await mockSession(page);
    let writes = 0;
    await page.route('**/api/v1' + path, (route) =>
      route.fulfill({ json: writes ? approved : sample }),
    );
    await page.route('**/approve', (route) => {
      writes++;
      if (outcome === 'lost') return route.abort();
      if (outcome === 'conflict') return route.fulfill({ status: 409 });
      return route.fulfill({ json: approved, status: 202 });
    });
    await page.goto(path);
    await page.getByRole('button', { name: 'Approve' }).click();
    await page.getByText('Confirm approval').click();
    await expect(page.getByText('Pending dispatch', { exact: true })).toBeVisible();
    if (outcome === 'conflict') await expect(page.getByText(/Another manager/)).toBeVisible();
    await page.reload();
    await expect(page.getByText('Pending dispatch', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
    expect(writes).toBe(1);
  });
}

test('a viewer sees reasons without review controls', async ({ page }) => {
  await mockSession(page, {
    ...manager,
    role: 'VIEWER',
    permissions: ['decision:read', 'dashboard:read', 'profile:read'],
  });
  await page.goto(path);
  await expect(page.getByText('ELIGIBLE_FOR_REACTIVATION')).toBeVisible();
  await expect(page.getByRole('button', { name: /Approve|Reject/ })).toHaveCount(0);
});

test('polling keeps stale data visible and stops after acceptance', async ({ page }) => {
  await mockSession(page);
  let reads = 0;
  await page.route('**/api/v1' + path, (route) => {
    reads++;
    if (reads === 2) return route.fulfill({ status: 503 });
    return route.fulfill({
      json: { ...approved, handoff_status: reads === 1 ? 'RETRY_SCHEDULED' : 'HANDOFF_ACCEPTED' },
    });
  });
  await page.goto(path);
  await expect(page.getByText('Retry scheduled', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Showing earlier results', { timeout: 9000 });
  await expect(page.getByText('Retry scheduled', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText(/delivery is unconfirmed/)).toBeVisible();
  await page.waitForTimeout(4500);
  expect(reads).toBe(3);
});

test('blocks duplicate review while the approval request is pending', async ({ page }) => {
  await mockSession(page);
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/approve', async (route) => {
    await hold;
    await route.fulfill({ json: approved });
  });
  await page.goto(path);
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByText('Confirm approval').click();
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeVisible();
  release();
  await expect(page.getByText('Approval saved.')).toBeVisible();
});

const failed = {
  ...approved,
  action_id: sample.decision_id,
  cycle: 1,
  handoff_status: 'HANDOFF_FAILED',
};

test('confirms a single retry and reads the saved receipt', async ({ page }) => {
  await mockSession(page);
  let writes = 0;
  await page.route('**/api/v1' + path, (route) =>
    route.fulfill({
      json: writes
        ? { ...failed, cycle: 2, handoff_status: 'HANDOFF_ACCEPTED', receipt_id: 'receipt-42' }
        : failed,
    }),
  );
  await page.route('**/actions/' + failed.action_id + '/retry', (route) => {
    writes++;
    return route.fulfill({ status: 202, json: {} });
  });
  await page.goto(path);
  await page.getByText('Retry handoff').click();
  expect(writes).toBe(0);
  await page.getByText('Confirm retry').click();
  await expect(page.getByLabel('Decision progress')).toContainText('Receipt received');
  await expect(page.getByText(/receipt-42/)).toBeVisible();
  expect(writes).toBe(1);
});

for (const viewer of [true, false]) {
  test('blocks retry for ' + (viewer ? 'a viewer' : 'unknown outcomes'), async ({ page }) => {
    await mockSession(
      page,
      viewer ? { ...manager, role: 'VIEWER', permissions: ['decision:read'] } : manager,
    );
    await page.route('**/api/v1' + path, (route) =>
      route.fulfill({ json: viewer ? failed : { ...failed, handoff_status: 'UNKNOWN' } }),
    );
    await page.goto(path);
    await expect(page.getByText('Cycle 1')).toBeVisible();
    await expect(page.getByText('Retry handoff')).toHaveCount(0);
  });
}
