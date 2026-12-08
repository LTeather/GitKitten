import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

/** An answer the interface cannot show. */
async function crash(page: Page) {
  await openWorkspace(page);
  await page.evaluate(() => ((window as any).__gitkittenTest.releases = [{ id: 1 }, null]));
  await page.keyboard.press('Control+7');
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
}

test('shows what happened and reloads into the repository', async ({ page }) => {
  await crash(page);
  await page.getByText('Details', { exact: true }).click();
  await expect(page.locator('.crash-screen pre')).toContainText('TypeError');
  await page.getByRole('button', { name: 'Reload', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
});

test('reloads without the repository, once', async ({ page }) => {
  await crash(page);
  await page.getByRole('button', { name: 'Reload without the repository' }).click();
  await expect(page.getByRole('button', { name: /Open a repository/ })).toBeEnabled();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
});
