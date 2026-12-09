import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('working changes fill the main section and closing restores history', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openWorkspace(page, { mode: 'syntax-preview' });
  await page.evaluate(() => localStorage.setItem('gitkitten.diff', '170'));
  await page.getByRole('button', { name: 'src/Settings.tsx', exact: true }).click();
  const diff = page.getByRole('region', { name: 'File diff' });
  await expect(diff).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeHidden();
  await expect(page.getByRole('separator', { name: 'Resize diff' })).toHaveCount(0);
  const content = (await page.locator('.center-panel').boundingBox())!;
  const box = (await diff.boundingBox())!;
  expect(Math.abs(content.y - box.y)).toBeLessThan(2);
  const status = (await page.locator('.center-panel > .status-bar').boundingBox())!;
  expect(Math.abs(content.height - box.height - status.height)).toBeLessThan(2);
  expect(Math.abs(box.y + box.height - status.y)).toBeLessThan(2);
  await expect(diff.locator('.diff-content')).toHaveCSS('background-color', 'rgb(15, 20, 28)');
  await expect(diff.locator('.diff-code')).toHaveCSS('background-color', 'rgb(19, 25, 35)');
  const code = (await diff.locator('.diff-code').boundingBox())!;
  expect(code.height).toBeLessThan(box.height - 100);
  await page.screenshot({ path: 'test-results/full-main-changes.png' });
  await diff.getByRole('button', { name: 'Split diff', exact: true }).click();
  await expect(diff.locator('.split-row')).not.toHaveCount(0);
  await page.screenshot({ path: 'test-results/full-main-split-changes.png' });
  await page.getByRole('button', { name: 'Close diff' }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  await page.getByRole('button', { name: 'src/Settings.tsx', exact: true }).click();
  // Find searches an open diff, and the history otherwise.
  await page.keyboard.press('Control+f');
  await expect(page.getByRole('textbox', { name: 'Find in this diff' })).toBeFocused();
  await page.getByRole('button', { name: 'Close diff' }).click();
  await page.keyboard.press('Control+f');
  await expect(page.getByRole('textbox', { name: 'Find a commit' })).toBeFocused();
  await expect(diff).toBeHidden();
});

test('the side-by-side choice is saved and kept for the next diff', async ({ page }) => {
  await openWorkspace(page, { mode: 'syntax-preview' });
  const file = page.getByRole('button', { name: 'src/Settings.tsx', exact: true });
  const diff = page.getByRole('region', { name: 'File diff' });
  await file.click();
  await diff.getByRole('button', { name: 'Split diff', exact: true }).click();
  await expect(diff.locator('.split-row')).not.toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => (window as any).__gitkittenTest.settings.splitDiff))
    .toBe(true);
  await page.getByRole('button', { name: 'Close diff' }).click();
  await file.click();
  await expect(diff.locator('.split-row')).not.toHaveCount(0);

  // A layout that cannot be saved goes back to the saved one.
  await page.evaluate(() => ((window as any).__gitkittenTest.saveSettingsError = true));
  await diff.getByRole('button', { name: 'Unified diff', exact: true }).click();
  await expect(page.getByText(/Could not save the diff layout/).first()).toBeVisible();
  await expect(diff.locator('.split-row')).not.toHaveCount(0);
});
