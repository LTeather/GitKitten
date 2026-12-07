import { chooseChoice } from './choice';
import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('choosing an external editor renames Open in… and is saved apart from Git', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.locator('summary', { hasText: 'External editor' }).click();
  const choice = dialog.getByRole('button', { name: 'External editor' });
  const save = dialog
    .locator('.settings-collapsible', { hasText: 'External editor' })
    .getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeDisabled();
  // A custom editor needs its program first.
  await chooseChoice(choice, 'custom');
  await expect(save).toBeDisabled();
  await expect(dialog.getByRole('textbox', { name: 'Editor program' })).toBeVisible();
  await chooseChoice(choice, 'cursor');
  await expect(dialog.getByRole('textbox', { name: 'Editor program' })).toHaveCount(0);
  await save.click();
  await expect(dialog.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.settings?.editor)).toBe(
    'cursor',
  );
  await page.getByRole('button', { name: 'Close dialog' }).click();

  await page.getByRole('button', { name: 'README.md', exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open in Cursor' }).click();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.fileActions)).toEqual([
    { file: 'README.md', action: 'editor' },
  ]);
});

test('right-clicking a diff line opens the editor there', async ({ page }) => {
  await openWorkspace(page, { mode: 'hunks' });
  await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
  const diff = page.getByRole('region', { name: 'File diff' });
  const open = async (text: string, line: number) => {
    await diff.locator('.diff-line', { hasText: text }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: `Open line ${line} in Visual Studio Code` }).click();
  };
  await open('gates = 12', 2);
  await diff
    .locator('.diff-line', { hasText: "'debug board', refresh" })
    .click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Discard added line 41…' })).toBeVisible();
  await page.screenshot({ path: 'test-results/diff-line-menu.png' });
  await page.keyboard.press('Escape');
  // A removed line opens where it used to be.
  await open("'debug board');", 41);
  const file = 'src/components/FlightBoard.tsx';
  expect(await page.evaluate(() => (window as any).__gitkittenTest.fileActions)).toEqual([
    { file, action: 'editor', line: 2 },
    { file, action: 'editor', line: 41 },
  ]);
});
