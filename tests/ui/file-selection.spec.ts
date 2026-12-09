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

test('changed files show in folders that choose, open and close together', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: 'In folders', exact: true }).click();
  const folders = page.locator('.change-folder');
  const fileBoxes = page.locator('.change-item:not(.change-folder) > input[type=checkbox]');
  await expect(folders.locator('.change-folder-name')).toHaveText([
    'src',
    'components',
    'hooks',
    'styles',
  ]);
  await expect(page.locator('.change-file-name')).toHaveText([
    'FlightBoard.tsx',
    'useDepartures.ts',
    'terminal.css',
    'README.md',
  ]);
  await page.screenshot({ path: 'test-results/changes-in-folders.png' });

  // A folder's full path shows on its icon too, as it does for a cut-off name.
  const styles = folders.filter({ hasText: 'styles' });
  await styles.locator('.folder-icon').hover();
  await expect(page.getByRole('tooltip')).toHaveText('src/styles');
  await styles.locator('.change-folder-name').hover();
  await expect(page.getByRole('tooltip')).toHaveText('src/styles');

  // A folder's checkbox chooses every file under it, and shows when only some are chosen.
  const src = page.getByRole('checkbox', { name: 'Include every file in src in commit' });
  await src.click();
  await expect(fileBoxes.and(page.locator(':checked'))).toHaveCount(1);
  await page
    .getByRole('checkbox', { name: 'Include src/hooks/useDepartures.ts in commit' })
    .click();
  await expect(src).not.toBeChecked();
  expect(await src.evaluate((box) => (box as HTMLInputElement).indeterminate)).toBe(true);
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toEqual([]);

  // Arrow keys close and open folders, and ← goes from a file to its folder.
  await page.locator('.change-file').nth(1).focus();
  await page.keyboard.press('ArrowLeft');
  const hooks = page.getByRole('button', { name: 'src/hooks, 1 file', exact: true });
  await expect(hooks).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(hooks).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.change-file')).toHaveCount(3);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.change-file')).toHaveCount(4);
  await page.getByRole('button', { name: 'src, 3 files', exact: true }).click();
  await expect(page.locator('.change-file-name')).toHaveText(['README.md']);

  // Filtering opens the folders holding a match.
  await page.getByRole('textbox', { name: 'Filter changed files' }).fill('terminal');
  await expect(page.locator('.change-file-name')).toHaveText(['terminal.css']);

  // The layout is remembered on this device.
  const layout = () => page.evaluate(() => localStorage.getItem('gitkitten.changes-layout'));
  expect(await layout()).toBe('tree');
  await page.getByRole('button', { name: 'As a list', exact: true }).click();
  expect(await layout()).toBe('list');
  await expect(page.locator('.change-folder')).toHaveCount(0);
  // The filter is still on, and the list shows whole paths again.
  await expect(page.locator('.change-file-name')).toHaveText(['src/styles/terminal.css']);
});
