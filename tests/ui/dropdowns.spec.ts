import { expect, test } from '@playwright/test';
import { settled } from './choice';
import { openWorkspace } from './workspace';

test('shared dropdowns support keyboard selection and dismiss before their dialog', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  await dialog.locator('summary', { hasText: 'External editor' }).click();
  const editor = dialog.getByRole('button', { name: /^External editor:/ });
  await settled(editor);
  await editor.focus();
  await page.keyboard.press('ArrowDown');
  const menu = page.getByRole('menu', { name: 'External editor', exact: true });
  await expect(menu).toBeVisible();
  await page.keyboard.press('c');
  await expect(menu.getByRole('menuitemradio', { name: 'Cursor', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(editor).toHaveText('Cursor');
  await expect(editor).toBeFocused();
  await editor.click();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(editor).toBeFocused();
  await editor.click();
  await page.keyboard.press('Tab');
  await expect(menu).toBeHidden();
  await editor.click();
  await dialog.getByRole('heading', { name: 'Settings', exact: true }).click();
  await expect(menu).toBeHidden();
  await expect(page.locator('select, datalist, [title]')).toHaveCount(0);
});

test('dropdown menus fit inside compact windows and restore focus', async ({ page }) => {
  await page.setViewportSize({ width: 1060, height: 650 });
  await openWorkspace(page);
  await page.getByRole('button', { name: /^Stashed changes/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Stashed changes' });
  const trigger = dialog.getByRole('button', { name: /^Saved stash:/ });
  await trigger.click();
  const menu = page.getByRole('menu', { name: 'Saved stash', exact: true });
  await expect(menu).toBeVisible();
  const rect = (await menu.boundingBox())!;
  expect(rect.x).toBeGreaterThanOrEqual(0);
  expect(rect.y).toBeGreaterThanOrEqual(0);
  expect(rect.x + rect.width).toBeLessThanOrEqual(1060);
  expect(rect.y + rect.height).toBeLessThanOrEqual(650);
  await page.screenshot({ path: 'test-results/shared-dropdown-stash.png' });
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(dialog).toBeVisible();
});
