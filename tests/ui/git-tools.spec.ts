import { expect, test, type Page } from '@playwright/test';

// Annotated tags, undo, picking several commits, content search, patches,
// bisect and recoverable discards, against the browser sandbox.

async function openSample(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  return errors;
}
const toast = (page: Page, text: string | RegExp) =>
  page.getByRole('status').filter({ hasText: text }).first();
const row = (page: Page, subject: string | RegExp) =>
  page.locator('.commit-row').filter({ hasText: subject });
/** Commit everything in Changes, leaving a clean working tree. */
async function commitAll(page: Page, summary: string) {
  await page.getByRole('tab', { name: /^Changes/ }).click();
  await page.getByRole('textbox', { name: 'Commit summary' }).fill(summary);
  await page.getByRole('button', { name: /^Commit \d+ files? to / }).click();
  await expect(page.getByRole('textbox', { name: 'Commit summary' })).toBeEmpty();
}

test('creates an annotated tag with a message', async ({ page }) => {
  const errors = await openSample(page);
  await row(page, 'Add an arrivals board').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Create tag…' }).click();
  const dialog = page.getByRole('dialog', { name: /^Create tag at / });
  await dialog.getByRole('textbox', { name: 'Tag name' }).fill('bad name');
  await expect(dialog.getByRole('alert')).toContainText('without spaces');
  await expect(dialog.getByRole('button', { name: 'Create tag' })).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Tag name' }).fill('v1.0.0');
  await dialog.getByRole('textbox', { name: 'Message (optional)' }).fill('First release');
  await dialog.getByRole('button', { name: 'Create tag' }).click();
  await expect(toast(page, 'Created annotated tag v1.0.0.')).toBeVisible();
  await expect(row(page, 'Add an arrivals board')).toContainText('v1.0.0');
  expect(errors).toEqual([]);
});

test('cherry-picks several commits, then undoes it', async ({ page }) => {
  const errors = await openSample(page);
  await commitAll(page, 'Board tweaks');
  await row(page, 'Stop passengers queueing at security').click();
  await row(page, 'Add a flight status badge').click({ modifiers: ['ControlOrMeta'] });
  await expect(page.locator('.commit-row.picked')).toHaveCount(2);
  await row(page, 'Add a flight status badge').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Cherry-pick 2 commits…' }).click();
  const choose = page.getByRole('dialog', { name: 'Cherry-pick 2 commits to a branch' });
  await choose.getByRole('option', { name: /^main/ }).click();
  await choose.getByRole('button', { name: 'Cherry-pick 2 commits to main' }).click();
  await expect(toast(page, 'Cherry-picked 2 commits.')).toBeVisible();
  await expect(row(page, 'Stop passengers queueing at security')).toHaveCount(2);
  await expect(row(page, 'Add a flight status badge')).toHaveCount(2);

  // Ctrl+Z offers to undo it; the copies leave main again.
  await page.getByLabel('Commit history', { exact: true }).focus();
  await page.keyboard.press('ControlOrMeta+z');
  const undo = page.getByRole('dialog', { name: 'Undo cherry-pick?' });
  await expect(undo).toContainText('Your working changes are kept.');
  await undo.getByRole('button', { name: 'Confirm' }).click();
  await expect(toast(page, 'Undone.')).toBeVisible();
  await expect(row(page, 'Add a flight status badge')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Undo cherry-pick' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('undoes deleting a tag from the history toolbar', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  const tag = page.locator('.branch-row', { hasText: 'v0.8.0' }).first();
  // Brought into view first, so the scroll does not close the menu it opens.
  await tag.scrollIntoViewIfNeeded();
  await expect(tag).toBeInViewport();
  await tag.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete tag…', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(toast(page, 'Deleted tag v0.8.0.')).toBeVisible();
  await expect(tag).toBeHidden();
  await page.getByRole('button', { name: 'Undo deletion of tag v0.8.0' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
  await expect(tag).toBeVisible();
});

test('searches for commits that changed some text', async ({ page }) => {
  await openSample(page);
  await page.getByRole('textbox', { name: 'Find a commit' }).fill('StatusBadge');
  await page.getByRole('button', { name: 'Search file changes' }).click();
  const results = page.getByRole('list', { name: 'Commits that changed this text' });
  await expect(results).toContainText('Add a flight status badge');
});

test('copies a commit as a patch and applies it to the working files', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = await openSample(page);
  await row(page, 'Add a flight status badge').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy as patch' }).click();
  await expect(toast(page, 'Copied the patch.')).toBeVisible();
  const patch = await page.evaluate(() => navigator.clipboard.readText());
  expect(patch).toContain('Subject: [PATCH] Add a flight status badge');

  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Apply patch…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Apply patch' });
  await dialog.getByRole('textbox', { name: 'Patch' }).fill('not a patch');
  await expect(dialog.getByRole('alert')).toContainText('no diff --git');
  await dialog.getByRole('textbox', { name: 'Patch' }).fill(patch);
  await dialog.getByRole('button', { name: 'Apply patch' }).click();
  await expect(toast(page, 'Applied the patch to your working files.')).toBeVisible();
  await page.getByRole('tab', { name: /^Changes/ }).click();
  await expect(
    page.getByRole('button', { name: 'src/components/StatusBadge.tsx', exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('bisects to the first bad commit and finishes', async ({ page }) => {
  const errors = await openSample(page);
  await commitAll(page, 'Board tweaks');
  await row(page, 'Start the airport simulator').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Start bisect from here…' }).click();
  await page
    .getByRole('dialog', { name: 'Start bisect?' })
    .getByRole('button', { name: 'Confirm' })
    .click();
  const bar = page.getByRole('region', { name: 'Bisect' });
  await expect(bar).toContainText('Bisecting');
  for (let step = 0; step < 6; step++) {
    if (await bar.getByRole('button', { name: 'Show commit' }).isVisible()) break;
    await bar.getByRole('button', { name: 'Bad' }).click();
    await expect(bar).not.toContainText('Working');
  }
  await expect(bar).toContainText('Found the first bad commit');
  await bar.getByRole('button', { name: 'Show commit' }).click();
  await bar.getByRole('button', { name: 'Finish bisect' }).click();
  await expect(bar).toBeHidden();
  await expect(page.getByLabel('Current branch', { exact: true })).toContainText('main');
  expect(errors).toEqual([]);
});

test('discarding explains that files go to the Trash', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: /^Changes/ }).click();
  await page.getByRole('button', { name: 'README.md', exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Discard changes…' }).click();
  await expect(page.getByRole('dialog')).toContainText(/moved to the (Recycle Bin|Trash)/);
});

test('applies a patch chosen from a file', async ({ page }) => {
  const errors = await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Apply patch…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Apply patch' });
  await expect(dialog.getByRole('textbox', { name: 'Patch' })).toBeFocused();
  const patch = [
    'diff --git a/NOTES.md b/NOTES.md',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/NOTES.md',
    '@@ -0,0 +1 @@',
    '+Remember the runway lights.',
    '',
  ].join('\n');
  await dialog.getByLabel('Patch file').setInputFiles({
    name: 'notes.patch',
    mimeType: 'text/x-patch',
    buffer: Buffer.from(patch),
  });
  await expect(dialog).toContainText('From notes.patch');
  await expect(dialog.getByRole('textbox', { name: 'Patch' })).toHaveValue(patch);
  await dialog.getByRole('button', { name: 'Apply patch' }).click();
  await expect(toast(page, 'Applied the patch to your working files.')).toBeVisible();
  await page.getByRole('tab', { name: /^Changes/ }).click();
  await expect(page.getByRole('button', { name: 'NOTES.md', exact: true })).toBeVisible();

  // An oversized file is refused before it is read.
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Apply patch…' }).click();
  await dialog.getByLabel('Patch file').setInputFiles({
    name: 'huge.patch',
    mimeType: 'text/x-patch',
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 'x'),
  });
  await expect(dialog.getByRole('alert')).toContainText('over 5 MB');
  expect(errors).toEqual([]);
});

test('picks several commits and opens their menu from the keyboard', async ({ page }) => {
  await openSample(page);
  await row(page, 'Rename the departure board').click();
  const graph = page.getByLabel('Commit history', { exact: true });
  await graph.focus();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.commit-row.picked')).toHaveCount(3);
  // Space takes the selected commit back out; Esc clears the rest.
  await page.keyboard.press('Space');
  await expect(page.locator('.commit-row.picked')).toHaveCount(2);
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Cherry-pick 2 commits…' })).toBeVisible();
  await page.keyboard.press('Escape');
  await graph.focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('.commit-row.picked')).toHaveCount(0);
  // With nothing picked, the menu key opens the selected commit's own menu.
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Copy SHA' })).toBeVisible();
});

test('offers to undo the last commit while history shows another branch', async ({ page }) => {
  const errors = await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.locator('.branch-name', { hasText: 'fix/passenger-routing' }).first().click();
  await expect(row(page, 'Add an arrivals board')).toHaveCount(0);
  await commitAll(page, 'Board tweaks');
  const last = page.getByRole('group', { name: 'Last commit' });
  await expect(last).toContainText('Board tweaks');
  await expect(last.getByRole('button', { name: 'Undo' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('closes the diff of a file once it is committed', async ({ page }) => {
  const errors = await openSample(page);
  await page.getByRole('tab', { name: /^Changes/ }).click();
  await page.getByRole('button', { name: 'README.md', exact: true }).click();
  const heading = page.locator('.diff-heading', { hasText: 'README.md' });
  await expect(heading).toBeVisible();
  await commitAll(page, 'Board tweaks');
  await expect(heading).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  expect(errors).toEqual([]);
});
