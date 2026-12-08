import { expect, test, type Locator, type Page } from '@playwright/test';

// This same test also runs against `vite preview` to verify the production bundle.
test('tooltips across the app have no native title source', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  await noNativeTooltips(page);
  const row = page.locator('.change-item', { hasText: 'src/components/FlightBoard.tsx' });
  // The icon map is a separate chunk, so the icon can arrive after the row.
  await expect(row.locator('.file-icon img')).toBeVisible({ timeout: 20_000 });
  await checkTooltip(page, row.locator('.file-icon'), 'React TypeScript file');
  await page.screenshot({ path: 'test-results/tooltips-sandbox.png' });
  await checkTooltip(page, row.locator('.change-file'), 'src/components/FlightBoard.tsx');
  await checkTooltip(page, row.locator('.change-status'), 'Modified');
  await checkTooltip(page, row.locator('.line-counts'), /added.*removed/);
  await checkTooltip(page, page.locator('.commit-row time').first(), /\d{4}/);
  await checkTooltip(page, page.locator('.status-bar .demo-badge'), /simulated/);
  await checkTooltip(page, page.locator('.status-bar .status-item').first(), /Current branch/);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await checkTooltip(
    page,
    page.getByRole('button', { name: 'New branch', exact: true }),
    'New branch',
  );
  await checkTooltip(
    page,
    page.getByRole('button', { name: 'Account menu', exact: true }),
    /GitHub account/,
  );
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  await noNativeTooltips(page);
  await page.getByRole('button', { name: 'Close dialog' }).click();
  expect(errors).toEqual([]);
});

async function noNativeTooltips(page: Page) {
  await expect(page.locator('[title], svg title')).toHaveCount(0);
}
async function checkTooltip(page: Page, target: Locator, text: string | RegExp) {
  await target.hover();
  await expect(page.getByRole('tooltip')).toHaveText(text);
  await expect(page.getByRole('tooltip')).toHaveCount(1);
  await noNativeTooltips(page);
}
