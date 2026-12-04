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
  await expect(page.locator('.hunk-summary')).toHaveText('2 of 4 changed lines selected');
  await expect(fileBox(page)).toBeChecked();
  expect(await indeterminate(page)).toBe(true);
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
});

test('a single-hunk file offers line choices but no hunk checkbox', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: FILE, exact: true }).click();
  await expect(page.locator('.diff-line').first()).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Include change/ })).toHaveCount(0);
  await expect(
    page.getByRole('checkbox', { name: /Include (added|removed) line/ }),
  ).not.toHaveCount(0);
});

test('leaves single lines out of a commit and sends their positions', async ({ page }) => {
  await openWorkspace(page, { mode: 'hunks' });
  await page.getByRole('button', { name: FILE, exact: true }).click();
  const hunk = page.getByRole('checkbox', { name: 'Include change 1 of 2 in commit' });
  const added = page.getByRole('checkbox', { name: /^Include added line \d+ in commit$/ }).first();
  await added.click();
  await expect(added).not.toBeChecked();
  // A partly chosen hunk shows as mixed, and so does the file.
  expect(await hunk.evaluate((box) => (box as HTMLInputElement).indeterminate)).toBe(true);
  expect(await indeterminate(page)).toBe(true);
  await expect(page.locator('.hunk-summary')).toHaveText('3 of 4 changed lines selected');

  // Keyboard: Space puts the line back, and again leaves it out.
  await added.focus();
  await page.keyboard.press('Space');
  await expect(added).toBeChecked();
  await page.keyboard.press('Space');
  await expect(added).not.toBeChecked();

  await page.getByRole('textbox', { name: 'Commit summary' }).fill('Some lines');
  await page.getByRole('button', { name: /^Commit \d+ files? to / }).click();
  const [request] = await mutations(page);
  const exclusion = request.hunks.find((item: { path: string }) => item.path === FILE);
  expect(exclusion.exclude).toEqual([]);
  expect(exclusion.lines).toHaveLength(1);
  const body = exclusion.lines[0].hunk.split('\n');
  expect(exclusion.lines[0].lines.map((line: number) => body[line][0])).toEqual(['+']);
});

test('dragging down the gutter toggles a run of lines', async ({ page }) => {
  await openWorkspace(page, { mode: 'hunks' });
  await page.getByRole('button', { name: FILE, exact: true }).click();
  const boxes = page.getByRole('checkbox', { name: /^Include (added|removed) line/ });
  const first = (await boxes.nth(0).boundingBox())!;
  const second = (await boxes.nth(1).boundingBox())!;
  await page.mouse.move(first.x + 7, first.y + 7);
  await page.mouse.down();
  await page.mouse.move(second.x + 7, second.y + 7, { steps: 3 });
  await page.mouse.up();
  await expect(boxes.nth(0)).not.toBeChecked();
  await expect(boxes.nth(1)).not.toBeChecked();
  await expect(boxes.nth(2)).toBeChecked();
  // The line and hunk checkboxes share one column.
  const hunk = (await page
    .getByRole('checkbox', { name: 'Include change 1 of 2 in commit' })
    .boundingBox())!;
  expect(Math.abs(hunk.x - first.x)).toBeLessThan(1);
  await page.screenshot({ path: 'test-results/line-staging.png' });
});
