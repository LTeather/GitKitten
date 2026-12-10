import { chooseChoice } from './choice';
import { expect, test, type Page } from '@playwright/test';

// Rewording, comparing, worktrees, signing settings and pull request line
// comments, run against the browser sandbox's simulated Git and GitHub.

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

test('edits the message of an unpushed commit; a pushed one needs confirmation', async ({
  page,
}) => {
  const errors = await openSample(page);
  await page.getByRole('button', { name: /Tune runway spacing/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit message…' }).click();
  const pushed = page.getByRole('dialog', { name: /Edit message of/ });
  await expect(pushed.getByRole('checkbox', { name: 'Rewrite pushed history' })).toBeVisible();
  await expect(pushed.getByRole('button', { name: 'Save message' })).toBeDisabled();
  await pushed.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: /Add an arrivals board/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit message…' }).click();
  const dialog = page.getByRole('dialog', { name: /Edit message of/ });
  const summary = dialog.getByRole('textbox', { name: 'Summary' });
  await expect(summary).toHaveValue('Add an arrivals board');
  await summary.fill('Add the arrivals board');
  await dialog.getByRole('textbox', { name: 'Description' }).fill('Shows incoming flights.');
  await dialog.getByRole('button', { name: 'Save message' }).click();
  await expect(toast(page, /Updated the message of/)).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Add the arrivals board/ })).toBeVisible();
  // Working changes are untouched.
  await page.getByRole('tab', { name: /^Changes/ }).click();
  await expect(
    page.getByRole('button', { name: 'src/hooks/useGates.ts', exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('compares a branch with the current one and opens a changed file', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page
    .locator('.branch-row', { hasText: 'feature/flight-board' })
    .first()
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Compare with main' }).click();
  const summary = page.locator('.compare-summary');
  await expect(summary).toContainText('feature/flight-board has 3 commits that main does not');
  await expect(page.getByRole('list', { name: 'Commits to compare' })).toContainText(
    'Add a flight status badge',
  );
  const files = page.getByRole('region', { name: 'Compared files' });
  await files.getByRole('button', { name: /StatusBadge\.tsx/ }).click();
  await expect(page.getByRole('region', { name: 'File diff' })).toContainText('StatusBadge');

  await page.getByRole('button', { name: 'Swap branches' }).click();
  await expect(summary).toContainText('main has 2 commits that feature/flight-board does not');
  await page.getByRole('button', { name: 'Close comparison' }).click();
  await expect(summary).toBeHidden();
});

test('adds a worktree for a new branch and removes it', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Worktrees & submodules' }).click();
  const dialog = page.getByRole('dialog', { name: 'Worktrees and submodules' });
  const list = dialog.getByRole('list', { name: 'Worktrees' });
  await expect(list).toContainText('main worktree');
  await expect(dialog).toContainText('vendor/runway-tools');
  await dialog.getByRole('textbox', { name: 'Branch', exact: true }).fill('spike/radar');
  await dialog.getByRole('textbox', { name: 'Folder', exact: true }).fill('/sandbox/radar');
  await dialog.getByRole('button', { name: 'Add worktree' }).click();
  await expect(toast(page, 'Added a worktree for spike/radar.')).toBeVisible();
  await expect(list).toContainText('/sandbox/radar');
  await expect(list).toContainText('spike/radar');

  await dialog.getByRole('button', { name: 'Remove worktree /sandbox/radar' }).click();
  await dialog
    .getByRole('group', { name: 'Confirm removal' })
    .getByRole('button', {
      name: 'Remove',
    })
    .click();
  await expect(list).not.toContainText('/sandbox/radar');
});

test('turns on SSH commit signing in settings', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await page.getByText('Commit signing', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Sign commits' }).check();
  await chooseChoice(page.getByRole('button', { name: 'Signing format' }), 'ssh');
  const section = page.locator('.settings-collapsible', { hasText: 'Commit signing' });
  // SSH needs a key.
  await section.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert').first()).toContainText('SSH signing needs a key');
  await page.getByRole('textbox', { name: 'Signing key' }).fill('~/.ssh/id_ed25519.pub');
  await section.getByRole('button', { name: 'Save' }).click();
  await expect(section.getByRole('status')).toHaveText('Saved.');
  await expect(section.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('comments on a pull request line and replies to a thread', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  await page.getByRole('button', { name: 'Light up the gates' }).click();
  const detail = page.getByLabel('Pull request #14');
  await expect(detail.getByLabel('1 comments')).toBeVisible();
  await detail.getByRole('button', { name: /terminal\.css/ }).click();
  const thread = detail.getByRole('group', { name: 'Comments by tabby-reviewer' });
  await expect(thread).toContainText('Teal reads nicely');

  await thread.getByRole('button', { name: 'Reply…' }).click();
  await thread.getByRole('textbox', { name: 'Reply' }).fill('Agreed!');
  await thread.getByRole('button', { name: 'Comment' }).click();
  await expect(thread).toContainText('Agreed!');

  await detail.getByRole('button', { name: 'Comment on old line 7' }).click();
  await detail.getByRole('textbox', { name: 'Comment on old line 7' }).fill('Keep this dark.');
  await detail.locator('.patch-composer').getByRole('button', { name: 'Comment' }).click();
  await expect(detail.getByRole('group', { name: 'Comments by demo-kitten' })).toContainText(
    'Keep this dark.',
  );
  await expect(detail.getByLabel('3 comments')).toBeVisible();
});

test('chooses a GitHub Enterprise server while signed out', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const server = page.locator('.github-server');
  await chooseChoice(server.getByRole('button', { name: 'Server' }), 'enterprise');
  const save = server.getByRole('button', { name: 'Save' });
  await expect(save).toBeDisabled();
  await server.getByRole('textbox', { name: 'Server address' }).fill('github.example.com');
  await server.getByRole('textbox', { name: 'OAuth app client ID' }).fill('Iv1.example');
  await save.click();
  await expect(server.getByRole('status')).toHaveText('Saved.');
});

test('deletes a branch from one dialog, on the remote too only when asked', async ({ page }) => {
  const errors = await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  const rows = (name: string) => page.locator('.branch-row', { hasText: name });
  const dialog = page.getByRole('dialog', { name: 'Delete branch' });
  const open = async (name: string) => {
    await rows(name).first().click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: /delete branch/i })).toHaveCount(1);
    await page.getByRole('menuitem', { name: 'Delete branch…' }).click();
    await expect(dialog.getByRole('button', { name: 'Delete', exact: true })).toBeEnabled();
  };

  await open('feature/flight-board');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  const remote = dialog.getByRole('checkbox', { name: 'Yes, delete this branch on origin' });
  await expect(remote).not.toBeChecked();
  await expect(dialog.getByRole('alert')).toBeHidden();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(toast(page, 'Deleted branch feature/flight-board.')).toBeVisible();
  await expect(rows('feature/flight-board')).toHaveCount(1);

  // Its commits are only on origin, so deleting it there as well would lose them.
  await open('fix/passenger-routing');
  await expect(dialog.getByRole('alert')).toBeHidden();
  await remote.check();
  await expect(dialog.getByRole('alert')).toContainText('may be lost');
  await dialog.screenshot({ path: 'test-results/delete-branch.png' });
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(toast(page, 'Deleted origin/fix/passenger-routing from the remote.')).toBeVisible();
  await expect(rows('fix/passenger-routing')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('pushes a new tag with the branch, like GitHub Desktop', async ({ page }) => {
  await openSample(page);
  const sync = page.locator('.sync-primary');
  await page.getByRole('button', { name: /Add an arrivals board/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Create tag…' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Tag name' }).fill('v0.9.0');
  await page.getByRole('button', { name: 'Create tag' }).click();
  await expect(toast(page, 'Created tag v0.9.0.')).toBeVisible();
  // The sample has incoming commits, so pull first; the tag still waits.
  await page.locator('.sync-menu > summary').click();
  await page.getByRole('button', { name: 'Pull', exact: true }).click();
  await expect(sync).toContainText('Push origin');
  await expect(sync).toContainText(/commits? and 1 tag to push/);
  const badge = sync.getByRole('img', { name: /commits? and 1 tag to push/ });
  const commits = Number((await badge.getAttribute('aria-label'))!.match(/^[0-9]+/)![0]);
  await expect(badge).toHaveText(String(commits + 1));
  await page.locator('.workspace-toolbar').screenshot({ path: 'test-results/tag-to-push.png' });
  await sync.click();
  await expect(toast(page, 'Pushed to remote with tag v0.9.0.')).toBeVisible();
  await expect(sync).toContainText('Fetch origin');
});

test('compares two commits, a tag and a commit with the working files', async ({ page }) => {
  const errors = await openSample(page);
  const summary = page.locator('.compare-summary');
  const files = page.getByRole('region', { name: 'Compared files' });

  // A commit against the working files counts edits not yet committed.
  await page
    .getByRole('button', { name: /Keep gate assignments in sync/ })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Compare with working files' }).click();
  await expect(page.getByRole('heading', { name: 'Compare changes' })).toBeVisible();
  await expect(summary).toContainText(
    /Your working files compared with [0-9a-f]{7}, \d+ commits later/,
  );
  await expect(page.getByRole('button', { name: 'Swap sides' })).toHaveCount(0);
  await files.getByRole('button').first().click();
  await expect(page.getByRole('region', { name: 'File diff' })).toBeVisible();
  await page.getByRole('button', { name: 'Close comparison' }).click();

  // Two picked commits, from the older to the newer.
  await page.getByRole('button', { name: /Start the airport simulator/ }).click();
  await page
    .getByRole('button', { name: /Keep gate assignments in sync/ })
    .click({ modifiers: ['Control'] });
  await page
    .getByRole('button', { name: /Keep gate assignments in sync/ })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Compare 2 commits' }).click();
  await expect(page.locator('.compare-refs')).toContainText(/[0-9a-f]{7}since[0-9a-f]{7}/);
  await expect(summary).toContainText(/has 2 commits that [0-9a-f]{7} does not/);
  await page.getByRole('button', { name: 'Swap sides' }).click();
  await expect(summary).toContainText(/is 2 commits behind it/);

  // A tag shows what the branch changed since it.
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  const tag = page.locator('.branch-row', { hasText: 'v0.8.0' }).first();
  await tag.scrollIntoViewIfNeeded();
  await expect(tag).toBeInViewport();
  await tag.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Compare with main' }).click();
  await expect(page.locator('.compare-refs')).toContainText('mainsincev0.8.0');
  await expect(summary).toContainText('main has');
  await page.screenshot({ path: 'test-results/compare-tag.png' });
  expect(errors).toEqual([]);
});
