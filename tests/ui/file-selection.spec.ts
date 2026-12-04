import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('Shift and Ctrl clicks select file rows and context actions use the whole selection', async ({
  page,
}) => {
  await openWorkspace(page);
  const files = page.locator('.change-file');
  await files.nth(0).click();
  await files.nth(2).click({ modifiers: ['Shift'] });
  await expect(page.locator('.change-item.row-selected')).toHaveCount(3);
  await files.nth(1).click({ modifiers: ['Control'] });
  await expect(page.locator('.change-item.row-selected')).toHaveCount(2);
  await files.nth(0).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Exclude 2 files from commit', exact: true }).click();
  await expect(page.locator('.change-item input:checked')).toHaveCount(2);
  await files.nth(0).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Discard changes in 2 files…', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('2 selected files');
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  const mutations = await page.evaluate(() => (window as any).__gitkittenTest.mutations);
  expect(mutations[0].action).toBe('discard_file');
  expect(mutations[0].paths).toHaveLength(2);
});

test('checkbox Shift-click includes and excludes ranges without changing Git staging', async ({
  page,
}) => {
  await openWorkspace(page);
  const boxes = page.locator('.change-item > input[type=checkbox]');
  await boxes.nth(0).click();
  await boxes.nth(3).click({ modifiers: ['Shift'] });
  await expect(page.locator('.change-item input:checked')).toHaveCount(0);
  await boxes.nth(0).click();
  await boxes.nth(2).click({ modifiers: ['Shift'] });
  await expect(page.locator('.change-item input:checked')).toHaveCount(3);
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toEqual([]);
});

test('keyboard range selection and select-all respect the visible file list', async ({ page }) => {
  await openWorkspace(page);
  const files = page.locator('.change-file');
  await files.first().click();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.change-item.row-selected')).toHaveCount(2);
  await page.keyboard.press('Control+a');
  await expect(page.locator('.change-item.row-selected')).toHaveCount(4);
  await page.screenshot({ path: 'test-results/multiple-file-selection.png' });
  await page.getByRole('textbox', { name: 'Filter changed files' }).fill('FlightBoard');
  await expect(page.locator('.change-item.row-selected')).toHaveCount(1);
  await page.locator('.change-file').click({ modifiers: ['Meta'] });
  await expect(page.locator('.change-item.row-selected')).toHaveCount(0);
});
