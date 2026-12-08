import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('Escape dismisses input and confirmation dialogs without running their actions', async ({
  page,
}) => {
  await openWorkspace(page);
  for (const action of ['Create tag…', 'Cherry-pick commit…']) {
    await page
      .getByRole('button', { name: /Add live departure status/ })
      .click({ button: 'right' });
    await page.getByRole('menuitem', { name: action, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toEqual([]);
});

test('Escape dismisses the merge method before its dialog and restores focus', async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel('Current branch', { exact: true }).click();
  await page.getByRole('button', { name: 'Choose a branch to merge into main' }).click();
  const dialog = page.getByRole('dialog', { name: 'Merge into main' });
  await dialog.getByRole('option', { name: /feature\/flight-board/ }).click();
  const toggle = dialog.getByRole('button', { name: 'Choose merge method' });
  await toggle.click();
  const menu = dialog.getByRole('menu', { name: 'Merge method' });
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(toggle).toBeFocused();
  await page.screenshot({ path: 'test-results/merge-menu-dismissed.png' });
  await toggle.dispatchEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toEqual([]);
});

test('Escape dismisses the remotes dialog', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Manage remotes', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Remotes' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
