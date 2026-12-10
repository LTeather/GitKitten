import { expect, test, type Page } from '@playwright/test';

// Rewriting pushed commits, all-history search, CI badges, unpushed tags and
// linked worktrees, against the browser sandbox.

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
const sync = (page: Page) => page.locator('.sync-primary');
async function commitAll(page: Page, summary: string) {
  await page.getByRole('tab', { name: /^Changes/ }).click();
  await page.getByRole('textbox', { name: 'Commit summary' }).fill(summary);
  await page.getByRole('button', { name: /^Commit \d+ files? to / }).click();
  await expect(page.getByRole('textbox', { name: 'Commit summary' })).toBeEmpty();
}

test('rewords a pushed commit only after confirming the shared-history warning', async ({
  page,
}) => {
  const errors = await openSample(page);
  await commitAll(page, 'Board tweaks');
  await page.getByRole('button', { name: /Rename the departure board/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit message…' }).click();
  const dialog = page.getByRole('dialog', { name: /^Edit message of / });
  await expect(dialog.getByRole('textbox', { name: 'Summary' })).toHaveValue(
    'Rename the departure board',
  );
  await dialog.getByRole('textbox', { name: 'Summary' }).fill('Rename the departures board');
  const save = dialog.getByRole('button', { name: 'Save message' });
  await expect(dialog.getByRole('alert')).toContainText(/force push/i);
  await expect(save).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'Rewrite pushed history' }).check();
  await save.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Rename the departures board/ })).toBeVisible();
  // The rewritten branch has diverged from origin, so it offers a pull.
  await expect(sync(page)).toContainText('Pull origin');
  expect(errors).toEqual([]);
});

test('searches all history and selects a match', async ({ page }) => {
  await openSample(page);
  await page.getByRole('textbox', { name: 'Find a commit' }).fill('status badge');
  await page.getByRole('button', { name: 'Search all history' }).click();
  const results = page.getByRole('list', { name: 'Matches in all history' });
  await expect(results).toContainText('Add a flight status badge');
  await results.getByRole('button', { name: /Add a flight status badge/ }).click();
  await expect(page.getByRole('heading', { name: 'Add a flight status badge' })).toBeVisible();
  // CI status shows in the commit inspector too.
  await expect(page.getByRole('button', { name: '1 failed 1 of 2 passed' })).toBeVisible();

  await page.getByRole('textbox', { name: 'Find a commit' }).fill('no such commit anywhere');
  await page.getByRole('button', { name: 'Search all history' }).click();
  await expect(results).toContainText('No commits match.');
});

test('shows CI status in the pull request list', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  await expect(
    page.getByRole('img', { name: 'Checks in progress: 2 of 3 passed' }).first(),
  ).toBeVisible();
});

test('offers to push tags that origin does not have yet', async ({ page }) => {
  await openSample(page);
  await expect(sync(page)).not.toContainText('tag');
  // v0.8.0 is on the current branch's history; once origin loses it, it waits to be pushed.
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  const tag = page.locator('.branch-row', { hasText: 'v0.8.0' }).first();
  // Brought into view first, so the scroll does not close the menu it opens.
  await tag.scrollIntoViewIfNeeded();
  await expect(tag).toBeInViewport();
  await tag.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete tag on origin…' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(sync(page)).toContainText('1 tag');
  await tag.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Push tag to origin' }).click();
  await expect(toast(page, 'Pushed tag v0.8.0 to origin.')).toBeVisible();
  await expect(sync(page)).not.toContainText('tag');
});

test('opens a linked worktree as its own repository', async ({ page }) => {
  const errors = await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Worktrees & submodules' }).click();
  const dialog = page.getByRole('dialog', { name: 'Worktrees and submodules' });
  await dialog.getByRole('textbox', { name: 'Branch', exact: true }).fill('feature/night-mode');
  await dialog.getByRole('textbox', { name: 'Folder', exact: true }).fill('/sandbox/night-mode');
  await dialog.getByRole('button', { name: 'Add worktree' }).click();
  const list = dialog.getByRole('list', { name: 'Worktrees' });
  await expect(list).toContainText('/sandbox/night-mode');
  await list
    .getByRole('listitem')
    .filter({ hasText: '/sandbox/night-mode' })
    .getByRole('button', { name: 'Open' })
    .click();
  await expect(page.getByLabel('Current branch', { exact: true })).toContainText(
    'feature/night-mode',
  );
  await page.getByRole('tab', { name: /^Changes/ }).click();
  await expect(page.getByText('No local changes.')).toBeVisible();
  expect(errors).toEqual([]);
});
