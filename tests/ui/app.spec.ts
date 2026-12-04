import { expect, test } from '@playwright/test';

test('welcome screen and read-only graph exploration', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome to GitKitten' })).toBeVisible();
  await page.getByRole('button', { name: 'Explore the interface' }).click();
  await expect(page.getByText('READ-ONLY DEMO')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Push origin/ })).toBeDisabled();
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit details' })).toBeVisible();
  await page.getByRole('button', { name: /README.md/ }).click();
  await expect(page.getByRole('region', { name: 'File diff' })).toBeVisible();
  await page.getByRole('button', { name: 'Split diff' }).click();
  await expect(page.locator('.split-row')).not.toHaveCount(0);
  await page.getByRole('button', { name: 'Close diff' }).click();
  await page.getByRole('button', { name: 'Show working changes' }).click();
  await expect(page.getByLabel('Commit summary')).toBeVisible();
  await page.screenshot({ path: 'test-results/gitkitten-workspace.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('search preserves topology and keyboard selection', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Explore the interface' }).click();
  await page.getByRole('textbox', { name: 'Find a commit' }).fill('security');
  await expect(page.getByText('1 matches in loaded history.')).toBeVisible();
  await page.getByRole('button', { name: 'Jump to first' }).click();
  await expect(
    page.getByRole('heading', { name: 'Fix passengers getting stuck at security' }),
  ).toBeVisible();
  await page.getByLabel('Commit history', { exact: true }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(
    page.getByRole('heading', { name: 'Improve pathfinding around gates' }),
  ).toBeVisible();
});
