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
  const action = page
    .locator('.status-bar')
    .getByRole('button', { name: 'Download update', exact: true });
  await expect(action).toHaveCSS('color', 'rgb(173, 152, 255)');
  expect(
    await action.evaluate((element) => element.parentElement?.nextElementSibling?.textContent),
  ).toBe('|');
  expect(await page.evaluate(() => (window as any).__gitkittenTest.updateInstalls)).toBe(0);
  await action.click();
  await expect(
    page.locator('.status-bar').getByRole('button', { name: 'Restart GitKitten', exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.updateRestarts)).toBe(0);
  await page
    .locator('.status-bar')
    .getByRole('button', { name: 'Restart GitKitten', exact: true })
    .click();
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
  await expect(
    page.locator('.status-bar').getByRole('button', { name: 'Download update', exact: true }),
  ).toBeVisible();
});

test('rejected update signatures never reach the restart step', async ({ page }) => {
  await desktop(page, 'bad-signature');
  await page
    .locator('.status-bar')
    .getByRole('button', { name: 'Download update', exact: true })
    .click();
  await expect(
    page.getByText(/Could not install the update:.*Invalid update signature/),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restart GitKitten', exact: true })).toHaveCount(0);
});

test('a pop-up announces the update and installs it', async ({ page }) => {
  await desktop(page, 'available');
  const popup = page.getByRole('region', { name: 'App update' });
  await expect(popup).toContainText('GitKitten 0.2.0 is available.');
  await popup.screenshot({ path: 'test-results/update-popup.png' });
  await page.screenshot({ path: 'test-results/update-popup-page.png' });
  expect(await page.evaluate(() => (window as any).__gitkittenTest.updateInstalls)).toBe(0);
  await popup.getByRole('button', { name: 'Download update' }).click();
  await expect(popup).toContainText('Update installed');
  await popup.getByRole('button', { name: 'Restart GitKitten' }).click();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.updateInstalls)).toBe(1);
  expect(await page.evaluate(() => (window as any).__gitkittenTest.updateRestarts)).toBe(1);
});

test('a dismissed update can still be installed from Settings', async ({ page }) => {
  await desktop(page, 'available');
  const popup = page.getByRole('region', { name: 'App update' });
  await popup.getByRole('button', { name: 'Later' }).click();
  await expect(popup).toHaveCount(0);
  await expect(
    page.locator('.status-bar').getByRole('button', { name: 'Download update' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Check for updates' }).click();
  await expect(settings.getByText('Version 0.2.0 is available.')).toBeVisible();
  await expect(popup).toHaveCount(0);
  await settings.getByRole('button', { name: 'Download update' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/update-settings.png' });
  await settings.getByRole('button', { name: 'Download update' }).click();
  await expect(settings.getByText('Version 0.2.0 is installed.')).toBeVisible();
  await settings.getByRole('button', { name: 'Restart GitKitten' }).click();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.updateRestarts)).toBe(1);
});
