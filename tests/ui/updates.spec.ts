import { expect, test, type Page } from '@playwright/test';

async function desktop(page: Page, mode: string) {
  await page.route(/^http:\/\/127\.0\.0\.1:\d+\/\?updates=/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace('/src/main.tsx', '/tests/ui/desktop-entry.ts'),
    });
  });
  await page.goto(`/?updates=${mode}`);
}

test('startup discovers an update but only installs and restarts on request', async ({ page }) => {
  await desktop(page, 'available');
  await expect(page.getByRole('button', { name: 'Download update', exact: true })).toBeVisible();
  const action = page
    .locator('.status-bar')
    .getByRole('button', { name: 'Download update', exact: true });
  await expect(action).toHaveCSS('color', 'rgb(173, 152, 255)');
  expect(
    await action.evaluate((element) => element.parentElement?.nextElementSibling?.textContent),
  ).toBe('|');
  expect(await page.evaluate(() => (window as any).__gitkittenTest.updateInstalls)).toBe(0);
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Restart GitKitten', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.updateRestarts)).toBe(0);
  await page.getByRole('button', { name: 'Restart GitKitten', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.updateRestarts)).toBe(1);
});

test('manual check reports current and unsigned builds skip network checks', async ({ page }) => {
  await desktop(page, 'disabled');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(page.getByText('Updates are not configured for this build.')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.updateChecks)).toBe(0);
  await page.evaluate(() => {
    (window as any).__gitkittenTest.updateMode = 'current';
  });
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(page.getByText('You are running the latest version.')).toBeVisible();
});

test('offline checks can be retried without blocking the app', async ({ page }) => {
  await desktop(page, 'offline');
  await expect(page.getByText(/Could not check for updates:.*Network unavailable/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeEnabled();
  await page.evaluate(() => {
    (window as any).__gitkittenTest.updateMode = 'available';
  });
  await page.getByRole('button', { name: 'Retry update check' }).click();
  await expect(page.getByRole('button', { name: 'Download update', exact: true })).toBeVisible();
});

test('rejected update signatures never reach the restart step', async ({ page }) => {
  await desktop(page, 'bad-signature');
  await page.getByRole('button', { name: 'Download update', exact: true }).click();
  await expect(
    page.getByText(/Could not install the update:.*Invalid update signature/),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restart GitKitten', exact: true })).toHaveCount(0);
});
