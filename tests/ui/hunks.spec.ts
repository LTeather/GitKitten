import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

const FILE = 'src/components/FlightBoard.tsx';
const mutations = (page: Page) => page.evaluate(() => (window as any).__gitkittenTest.mutations);
const fileBox = (page: Page) =>
  page.getByRole('checkbox', { name: `Include ${FILE} in commit`, exact: true });
const indeterminate = (page: Page) =>
  fileBox(page).evaluate((box) => (box as HTMLInputElement).indeterminate);

test('leaves one hunk out of a commit and sends its exact text', async ({ page }) => {
  await openWorkspace(page, { mode: 'hunks' });
  await page.getByRole('button', { name: FILE, exact: true }).click();
  const second = page.getByRole('checkbox', { name: 'Include change 2 of 2 in commit' });
  await expect(
    page.getByRole('checkbox', { name: 'Include change 1 of 2 in commit' }),
  ).toBeChecked();
  await expect(second).toBeChecked();
  // With several hunks the @@ lines stay as separators, but the file header goes.
  const diff = page.getByRole('region', { name: 'File diff' });
  await expect(diff.locator('.hunk-header')).toHaveCount(2);
  await expect(diff).not.toContainText('diff --git');

  await second.uncheck();
  await expect(page.locator('.hunk-summary')).toHaveText('1 of 2 changes selected');
  await expect(fileBox(page)).toBeChecked();
  expect(await indeterminate(page)).toBe(true);
  await expect(page.locator('.composer-hint')).toContainText('4 selected · 1 partial');
  expect(await mutations(page)).toEqual([]);

  await page.getByRole('textbox', { name: 'Commit summary' }).fill('Rename the board');
  await page.getByRole('button', { name: 'Commit 4 files to main', exact: true }).click();
  const [commit] = await mutations(page);
  expect(commit.action).toBe('commit_selected');
  expect(commit.paths).toContain(FILE);
  expect(commit.hunks).toEqual([
    {
      path: FILE,
      exclude: [
        "@@ -40,2 +40,2 @@\n const refresh = 30;\n-console.log('debug board');\n+console.log('debug board', refresh);",
      ],
    },
  ]);
});

test('hunk choices and the file checkbox stay in step', async ({ page }) => {
  await openWorkspace(page, { mode: 'hunks' });
  await page.getByRole('button', { name: FILE, exact: true }).click();
  const first = page.getByRole('checkbox', { name: 'Include change 1 of 2 in commit' });
  const second = page.getByRole('checkbox', { name: 'Include change 2 of 2 in commit' });

  // Leaving out every hunk leaves out the file.
  await first.uncheck();
  await second.uncheck();
  await expect(fileBox(page)).not.toBeChecked();
  expect(await indeterminate(page)).toBe(false);

  // Picking one hunk of an unselected file selects only that hunk.
  await second.check();
  await expect(first).not.toBeChecked();
  await expect(fileBox(page)).toBeChecked();
  expect(await indeterminate(page)).toBe(true);

  // The file checkbox is all-or-nothing.
  await fileBox(page).uncheck();
  await fileBox(page).check();
  await expect(first).toBeChecked();
  await expect(second).toBeChecked();
  expect(await indeterminate(page)).toBe(false);
  await expect(page.locator('.composer-hint')).toContainText('full files');
});

test('single-hunk and untracked previews offer no hunk choice', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: FILE, exact: true }).click();
  await expect(page.locator('.diff-line').first()).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Include change/ })).toHaveCount(0);
});
