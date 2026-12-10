import { chooseChoice } from './choice';
import { expect, test, type Page } from '@playwright/test';

// These run the real app in the browser sandbox (no IPC fixtures): every
// action goes through the simulated Git and GitHub backend.

async function openSample(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByText('Browser sandbox.')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  await expect(page.getByText('BROWSER SANDBOX')).toBeVisible();
  return errors;
}
const toast = (page: Page, text: string | RegExp) =>
  page.getByRole('status').filter({ hasText: text }).first();
const commitButton = (page: Page) => page.getByRole('button', { name: /^Commit \d+ files? to / });

test('bundled kitten avatars load for the sandbox account, commit authors and reviewers', async ({
  page,
}) => {
  const external: string[] = [];
  page.on('request', (request) => {
    if (!new URL(request.url()).hostname.match(/^(127\.0\.0\.1|localhost)$/))
      external.push(request.url());
  });
  const errors = await openSample(page);
  // The toolbar and commit footer share Demo Kitten's local portrait.
  const demo = page.locator('img[src="/sandbox/avatars/demo-kitten.webp"]').first();
  await expect(demo).toBeVisible();
  await expect.poll(() => demo.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(256);
  await expect(
    page.locator('.graph-avatar[href="/sandbox/avatars/tabby-reviewer.webp"]').first(),
  ).toBeVisible();
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  await page.getByRole('button', { name: 'Light up the gates' }).click();
  const detail = page.getByLabel('Pull request #14');
  for (const name of ['tabby-reviewer', 'calico-ops']) {
    const avatar = detail.locator(`img[src="/sandbox/avatars/${name}.webp"]`).first();
    await expect(avatar).toBeVisible();
    await expect
      .poll(() => avatar.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBe(256);
  }
  await page.screenshot({ path: 'test-results/sandbox-kitten-avatars.png' });
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test('commits one hunk of a file and keeps the other pending', async ({ page }) => {
  const errors = await openSample(page);
  await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Include change 2 of 2 in commit' }).uncheck();
  await page.getByRole('textbox', { name: 'Commit summary' }).fill('Board now boarding');
  await commitButton(page).click();
  await page.getByRole('button', { name: 'Close diff', exact: true }).click();
  await expect(page.getByRole('button', { name: /Board now boarding/ })).toBeVisible();

  // The footer change is still waiting, as the only hunk left.
  await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
  const diff = page.getByRole('region', { name: 'File diff' });
  await expect(diff).toContainText('Updated every 30 seconds');
  await expect(diff).not.toContainText('Departures now boarding');
  expect(errors).toEqual([]);
});

test('stashes work, then resolves a merge conflict in the editor', async ({ page }) => {
  // Three conflicted files to resolve, one after another.
  test.setTimeout(60_000);
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page
    .getByRole('button', { name: 'Stash changes including untracked files', exact: true })
    .click();
  await page.getByRole('textbox').last().fill('Before merging');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('On main: Before merging')).toBeVisible();

  await page
    .locator('.branch-row', { hasText: 'feature/flight-board' })
    .first()
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Merge feature/flight-board into main…' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  const notice = page.locator('.operation-notice');
  await expect(notice).toContainText('Merge in progress');

  await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
  const editor = page.getByRole('region', { name: 'Conflict editor' });
  // The editor starts in the three-way view; the sample has two conflicts in this file.
  await editor.getByRole('button', { name: 'Conflict choices', exact: true }).click();
  await expect(editor).toContainText('Current · HEAD');
  await expect(editor).toContainText('0 of 2 conflicts resolved');
  await editor.getByRole('button', { name: 'Incoming for the rest' }).click();
  await editor.getByRole('button', { name: 'Save and mark resolved' }).click();
  // Once resolved, the file is ticked to go into the merge commit.
  await expect(
    page.getByRole('checkbox', { name: 'Include src/components/FlightBoard.tsx in commit' }),
  ).toBeChecked();
  // Both branches added to the README: keep both sections.
  await page.getByRole('button', { name: 'README.md', exact: true }).click();
  // The next file opens in the view used last.
  await expect(editor.getByRole('button', { name: 'Three-way view', exact: true })).toBeVisible();
  await editor.getByRole('button', { name: 'Use both' }).click();
  await editor.getByRole('button', { name: 'Save and mark resolved' }).click();
  await expect(page.getByRole('checkbox', { name: 'Include README.md in commit' })).toBeChecked();
  // The incoming branch deleted the notes that main changed.
  await page.getByRole('button', { name: 'docs/runway-notes.md', exact: true }).click();
  await expect(editor).toContainText('The incoming side deleted this file');
  await editor.getByRole('button', { name: 'Accept deletion (incoming)' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(editor).toBeHidden();
  await notice.getByRole('button', { name: 'Continue merge' }).click();
  await expect(notice).toBeHidden();
  await expect(
    page.getByRole('button', { name: /Merge branch 'feature\/flight-board'/ }),
  ).toBeVisible();
});

test('stashes or discards every change from the changed files header', async ({ page }) => {
  await openSample(page);
  const header = page.locator('.changes-select-all');
  await header.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Stash all changes…' }).click();
  await page.getByRole('dialog', { name: 'Stash all changes' }).getByRole('textbox').fill('All');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('No local changes.')).toBeVisible();

  await expect(page.getByRole('button', { name: /Stashed changes/ })).toBeVisible();

  // A fresh sandbox has its changes back.
  await openSample(page);
  await header.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Discard all changes…' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('No local changes.')).toBeVisible();
});

test('merges a branch chosen from the branch picker', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page
    .getByRole('button', { name: 'Stash changes including untracked files', exact: true })
    .click();
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByLabel('Current branch', { exact: true }).click();
  await page.getByRole('button', { name: 'Choose a branch to merge into main' }).click();
  const dialog = page.getByRole('dialog', { name: 'Merge into main' });
  await expect(dialog.getByRole('button', { name: 'Create a merge commit' })).toBeDisabled();
  // The current branch cannot be merged into itself.
  await expect(dialog.getByRole('option', { name: /^main/ })).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Filter branches' }).fill('flight');
  await dialog.getByRole('option', { name: /feature\/flight-board/ }).click();
  await expect(dialog.getByRole('status')).toHaveText(
    /This will merge \d+ commits? from feature\/flight-board into main\./,
  );
  await dialog.getByRole('button', { name: 'Merge feature/flight-board into main' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.operation-notice')).toContainText('Merge in progress');
});

test('squash-merges a branch chosen with the merge method arrow', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page
    .getByRole('button', { name: 'Stash changes including untracked files', exact: true })
    .click();
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByLabel('Current branch', { exact: true }).click();
  await page.getByRole('button', { name: 'Choose a branch to merge into main' }).click();
  const dialog = page.getByRole('dialog', { name: 'Merge into main' });
  await dialog.getByRole('option', { name: /fix\/passenger-routing/ }).click();
  await dialog.getByRole('button', { name: 'Choose merge method' }).click();
  const methods = dialog.getByRole('menu', { name: 'Merge method' });
  await expect(
    methods.getByRole('menuitemradio', { name: /Create a merge commit/ }),
  ).toHaveAttribute('aria-checked', 'true');
  await methods.getByRole('menuitemradio', { name: /Squash and merge/ }).click();
  await expect(methods).toBeHidden();
  await expect(dialog.getByRole('status')).toHaveText(
    /This will squash \d+ commits? from fix\/passenger-routing into one commit on main\./,
  );
  await dialog
    .getByRole('button', { name: 'Squash and merge fix/passenger-routing into main' })
    .click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, 'Squashed fix/passenger-routing into one commit.')).toBeVisible();
  await expect(
    page.getByRole('button', { name: /Squashed commit of 'fix\/passenger-routing'/ }),
  ).toBeVisible();
});

test('a branch the current one already contains cannot be merged', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page
    .getByRole('button', { name: 'Stash changes including untracked files', exact: true })
    .click();
  await page.getByRole('button', { name: 'Continue' }).click();
  // An older commit of main, on a branch of its own.
  await page.getByRole('button', { name: /Tune runway spacing/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Create branch from commit…' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('hotfix/runway');
  await page.getByRole('button', { name: 'Continue' }).click();
  const current = page.getByLabel('Current branch', { exact: true });
  await expect(current).toContainText('hotfix/runway');
  await current.click();
  await page.getByRole('option', { name: /^main/ }).click();
  await expect(current).toContainText('main');

  await current.click();
  await page.getByRole('button', { name: 'Choose a branch to merge into main' }).click();
  const dialog = page.getByRole('dialog', { name: 'Merge into main' });
  await dialog.getByRole('option', { name: /hotfix\/runway/ }).click();
  await expect(dialog.getByRole('status')).toHaveText(
    'This branch is up to date with hotfix/runway.',
  );
  await expect(dialog.getByRole('button', { name: 'Create a merge commit' })).toBeDisabled();
});

test('reviews and squash-merges a pull request, then fetches it', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  await page.getByRole('button', { name: 'Light up the gates' }).click();
  const detail = page.getByLabel('Pull request #14');
  await expect(detail).toContainText('feature/gate-lights');
  await detail.getByRole('button', { name: 'Approve' }).click();
  await expect(toast(page, 'Approved.')).toBeVisible();
  await chooseChoice(detail.getByRole('button', { name: 'Merge method' }), 'squash');
  await detail.getByRole('button', { name: 'Merge pull request' }).click();
  await detail.getByRole('button', { name: 'Confirm merge' }).click();
  await expect(toast(page, /Merged into main/)).toBeVisible();

  // Your own pull request conflicts with main and cannot merge yet.
  await page.getByRole('button', { name: 'Live departure board' }).click();
  const own = page.getByLabel('Pull request #15');
  await expect(own.locator('.pr-blocker')).toContainText('conflicts');
  await expect(own.getByRole('button', { name: 'Approve' })).toBeDisabled();

  await page.getByLabel('Close GitHub panel').click();
  await page.getByLabel('Sync options').click();
  await page
    .locator('.sync-menu')
    .getByRole('button', { name: 'Fetch origin', exact: true })
    .click();
  await expect(page.getByRole('button', { name: /Light up the gates \(#14\)/ })).toBeVisible();
});

test('search preserves topology and keyboard selection', async ({ page }) => {
  await openSample(page);
  await page.getByRole('textbox', { name: 'Find a commit' }).fill('runway spacing');
  await expect(page.locator('.search-count')).toHaveText(/^1 match in \d+ loaded commits$/);
  await page.getByRole('textbox', { name: 'Find a commit' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Tune runway spacing' })).toBeVisible();
  await page.getByLabel('Commit history', { exact: true }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(
    page.getByRole('heading', { name: 'Draw the second terminal on the airport map' }),
  ).toBeVisible();
});

test('commit menu actions change the simulated repository', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page
    .getByRole('button', { name: 'Stash changes including untracked files', exact: true })
    .click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('tab', { name: /^Changes/ }).click();
  await expect(page.getByText('No local changes.')).toBeVisible();

  await page.getByRole('button', { name: /Add an arrivals board/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Revert changes in commit…' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('button', { name: /Revert "Add an arrivals board"/ })).toBeVisible();

  await page.getByRole('button', { name: /Tune runway spacing/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Create branch from commit…' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('hotfix/runway');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Current branch', { exact: true })).toContainText('hotfix/runway');
});

test('undoes an unpushed commit and puts its message back in the commit box', async ({ page }) => {
  await openSample(page);
  // A pushed commit can only be reverted.
  await page.getByRole('button', { name: /Tune runway spacing/ }).click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Undo commit' })).toBeDisabled();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: /Add an arrivals board/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Undo commit' }).click();
  await expect(toast(page, 'Undid the commit.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Add an arrivals board/ })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Commit summary' })).toHaveValue(
    'Add an arrivals board',
  );
  await expect(
    page.getByRole('button', { name: 'src/components/ArrivalsBoard.tsx', exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/undo-commit.png' });
});

test('the last unpushed commit can be undone from under the changes', async ({ page }) => {
  await openSample(page);
  const bar = page.getByRole('group', { name: 'Last commit' });
  await expect(bar).toContainText('Add an arrivals board');
  await expect(bar).toContainText(/Committed (\d+ (hours?|min) ago|on )/);
  await page.screenshot({ path: 'test-results/last-commit-bar.png' });
  await bar.getByRole('button', { name: 'Undo' }).click();
  await expect(toast(page, 'Undid the commit.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Commit summary' })).toHaveValue(
    'Add an arrivals board',
  );
  // The new tip is already on origin, so there is nothing left to undo.
  await expect(bar).toBeHidden();

  // A fresh commit offers its own undo straight away.
  await page.getByRole('button', { name: /^Commit \d+ files? to / }).click();
  await expect(bar).toContainText('Committed just now');
  await expect(bar).toContainText('Add an arrivals board');
  await bar.screenshot({ path: 'test-results/last-commit-fresh.png' });
});

test('commits single lines of a change and keeps the rest pending', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
  const diff = page.getByRole('region', { name: 'File diff' });
  // Leave out the whole second change, then one added line of the first.
  await page.getByRole('checkbox', { name: 'Include change 2 of 2 in commit' }).uncheck();
  const added = diff.getByRole('checkbox', { name: /^Include added line/ });
  const keep = await added.count();
  expect(keep).toBeGreaterThan(0);
  // The first change's only added line: commit its removal but not the new title.
  await added.first().click();
  await page.getByRole('textbox', { name: 'Commit summary' }).fill('Part of the board');
  await commitButton(page).click();
  await expect(toast(page, 'Commit created.')).toBeVisible();
  // The file still has changes, so its diff stays open over the history.
  await page.getByRole('button', { name: 'Close diff' }).click();
  await expect(page.getByRole('button', { name: /Part of the board/ })).toBeVisible();
  // The file still has pending changes: the left-out line and the second change.
  await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
  await expect(diff).toContainText('Updated every 30 seconds');
  await expect(diff.getByRole('checkbox', { name: /^Include added line/ })).not.toHaveCount(0);
});

test('clones one of your repositories from the list into a chosen folder', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Clone repository/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Clone a repository' });
  const list = dialog.getByRole('list', { name: 'Your repositories' });
  await expect(list.getByRole('button', { name: /kitten\/idle-airways/ })).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Filter your repositories' }).fill('runway');
  await expect(list.getByRole('button')).toHaveCount(1);
  await list.getByRole('button', { name: /kitten\/runway-tools/ }).click();

  const url = dialog.getByRole('textbox', { name: /Repository URL/ });
  const path = dialog.getByRole('textbox', { name: /Local path/ });
  await expect(url).toHaveValue('https://github.com/kitten/runway-tools.git');
  // The default folder is beside your most recent repository.
  await expect(path).toHaveValue('/sandbox/runway-tools');
  await chooseChoice(dialog.getByRole('button', { name: 'Clone with' }), 'ssh');
  await expect(url).toHaveValue('git@github.com:kitten/runway-tools.git');
  await chooseChoice(dialog.getByRole('button', { name: 'Clone with' }), 'https');
  await dialog.getByRole('button', { name: 'Choose…' }).click();
  await expect(path).toHaveValue('/sandbox/clones/runway-tools');
  await page.screenshot({ path: 'test-results/clone-dialog.png' });

  await dialog.getByRole('button', { name: 'Clone', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  await expect(page.locator('.repo-picker strong')).toHaveText('runway-tools');
});

test('renaming a branch keeps it in the lists under its new name', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page
    .locator('.branch-row', { hasText: 'fix/passenger-routing' })
    .first()
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename…' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('fix/security-queue');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(toast(page, 'Renamed fix/passenger-routing to fix/security-queue.')).toBeVisible();
  await expect(
    page.locator('.branch-row', { hasText: 'fix/security-queue' }).first(),
  ).toBeVisible();
  await expect(
    page.locator('.branch-row .branch-name', { hasText: /^fix\/passenger-routing$/ }),
  ).toHaveCount(0);
});

test('amends the last commit message, then resets back to the pushed commit', async ({ page }) => {
  await openSample(page);
  const bar = page.getByRole('group', { name: 'Last commit' });
  await bar.getByRole('button', { name: 'Amend' }).click();
  const amending = page.getByRole('group', { name: 'Amending' });
  await expect(amending).toContainText('Add an arrivals board');
  const summary = page.getByRole('textbox', { name: 'Commit summary' });
  await expect(summary).toHaveValue('Add an arrivals board');
  // Leave the working changes out: only the message changes.
  await page.getByRole('checkbox', { name: 'Select all visible files' }).uncheck();
  await summary.fill('Add the arrivals board');
  await page.getByRole('button', { name: 'Amend last commit', exact: true }).click();
  await expect(toast(page, 'Commit amended.')).toBeVisible();
  await expect(amending).toBeHidden();
  await expect(page.getByRole('button', { name: /Add the arrivals board/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Add an arrivals board/ })).toHaveCount(0);

  await page.getByRole('button', { name: /Rename the departure board/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Reset to this commit…' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(toast(page, /Reset to /)).toBeVisible();
  await expect(page.getByRole('button', { name: /Add the arrivals board/ })).toHaveCount(0);
  // The commit's file is back among the working changes (close the inspector
  // that right-clicking opened).
  await page.getByRole('button', { name: 'Show working changes' }).click();
  await expect(
    page.getByRole('button', { name: 'src/components/ArrivalsBoard.tsx', exact: true }),
  ).toBeVisible();
});

test('pushes a tag to origin and deletes it there', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  const tag = page.locator('.branch-row', { hasText: 'v0.8.0' }).first();
  await tag.scrollIntoViewIfNeeded();
  await expect(tag).toBeInViewport();
  await tag.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Push tag to origin' }).click();
  await expect(toast(page, 'Pushed tag v0.8.0 to origin.')).toBeVisible();
  await tag.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete tag on origin…' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(toast(page, 'Deleted tag v0.8.0 from origin.')).toBeVisible();
  // Deleting it again fails: it is no longer on origin.
  await tag.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete tag on origin…' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'remote ref does not exist' }).first(),
  ).toBeVisible();
});

test('adds, renames and removes a remote', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Manage remotes' }).click();
  const dialog = page.getByRole('dialog', { name: 'Remotes' });
  const list = dialog.getByRole('list', { name: 'Remotes' });
  await expect(list).toContainText('https://github.com/kitten/idle-airways.git');

  await dialog.getByRole('textbox', { name: 'Remote name' }).fill('upstream');
  await dialog
    .getByRole('textbox', { name: 'Remote URL' })
    .fill('https://github.com/airport/idle-airways.git');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(list.getByText('upstream', { exact: true })).toBeVisible();
  await expect(toast(page, 'Added remote upstream.')).toBeVisible();

  await dialog.getByRole('button', { name: 'Rename upstream' }).click();
  await dialog.getByRole('textbox', { name: 'New name for upstream' }).fill('airport');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(list.getByText('airport', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/remotes-dialog.png' });

  await dialog.getByRole('button', { name: 'Remove airport' }).click();
  await dialog
    .getByRole('group', { name: 'Remove airport' })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(list.getByText('airport', { exact: true })).toHaveCount(0);
  await expect(toast(page, 'Removed remote airport.')).toBeVisible();
});

test('narrows history to one file and blames its lines', async ({ page }) => {
  await openSample(page);
  const file = page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true });
  await file.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Show file history' }).click();
  await expect(
    page.getByRole('heading', { name: /History of src\/components\/FlightBoard\.tsx/ }),
  ).toBeVisible();
  // Commits that never touched the file are gone, and so are commits that
  // touched it only on another branch: file history follows the current branch.
  await expect(page.getByRole('button', { name: /Tune runway spacing/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Rename the departure board/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Show live departure status/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show all history' }).click();
  await expect(page.getByRole('button', { name: /Tune runway spacing/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Show live departure status/ })).toBeVisible();

  await file.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Blame', exact: true }).click();
  const blame = page.getByRole('region', { name: 'Blame' });
  await expect(blame).toContainText('Not committed yet');
  await expect(blame.locator('.blame-author').first()).toHaveText(/Demo Kitten|Tabby Reviewer/);
  await page.screenshot({ path: 'test-results/blame.png' });
  // A commit in the gutter opens it in the history.
  await blame.locator('button.blame-commit').first().click();
  await expect(blame).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Commit details' })).toBeVisible();
});

test('discards one change of a file from the diff, keeping the other', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
  const diff = page.getByRole('region', { name: 'File diff' });
  await diff
    .locator('.diff-line.add', { hasText: 'Departures now boarding' })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Discard change 1…' }).click();
  await expect(page.getByRole('dialog')).toContainText('cannot be undone');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(toast(page, /Discarded the chosen lines/)).toBeVisible();
  // The title change is gone; the footer change is still there.
  await expect(diff).not.toContainText('Departures now boarding');
  await expect(diff).toContainText('Updated every 30 seconds');
});

test('stashes one file and leaves the other changes alone', async ({ page }) => {
  await openSample(page);
  const board = page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true });
  await board.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Stash file…' }).click();
  await expect(page.getByRole('dialog')).toContainText('Stash src/components/FlightBoard.tsx');
  await page.getByRole('dialog').getByRole('textbox').fill('Board only');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(board).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'README.md', exact: true })).toBeVisible();

  // Restoring the stash brings just that file back.
  await page.getByRole('button', { name: /^Stashed changes/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Stashed changes' });
  await expect(dialog).toContainText('Board only');
  await dialog.getByRole('button', { name: 'Restore changes', exact: true }).click();
  await expect(board).toBeVisible();
});

test('background fetches show a project with commits to pull', async ({ page }) => {
  await page.clock.install();
  const errors = await openSample(page);
  await page.locator('.repo-picker > summary').click();
  const menu = page.locator('.repo-picker .menu-popover');
  // The sample has a commit to push; runway-tools already knew of one to pull.
  await expect(
    menu.locator('.recent-menu-item', { hasText: 'idle-airways' }).locator('.sync-counts'),
  ).toHaveAccessibleName('1 commit to push');
  const tools = menu.locator('.recent-menu-item', { hasText: 'runway-tools' });
  await expect(tools.getByRole('img')).toHaveAccessibleName('1 commit to pull');
  await page.screenshot({ path: 'test-results/project-counts.png' });

  // The first background fetch of other projects finds the second commit.
  await page.clock.runFor(30_000);
  await expect(tools.getByRole('img')).toHaveAccessibleName('2 commits to pull');
  // Hovering a badge explains it.
  await tools.getByRole('img').hover();
  await expect(page.getByRole('tooltip')).toHaveText('2 commits to pull');
  await page.screenshot({ path: 'test-results/project-counts-fetched.png' });

  // Nothing was pulled: opening it offers the pull, with the count.
  await tools.click();
  const sync = page.locator('.sync-primary');
  await expect(sync).toContainText('Pull origin');
  await expect(sync.getByRole('img', { name: '2 commits to pull' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('brings back a commit that an undo left behind', async ({ page }) => {
  await openSample(page);
  const header = page.locator('.changes-select-all');
  const discardAll = async () => {
    await header.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Discard all changes…' }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText('No local changes.')).toBeVisible();
  };
  await discardAll();
  await page
    .getByRole('group', { name: 'Last commit' })
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect(toast(page, 'Undid the commit.')).toBeVisible();
  await discardAll();
  await expect(page.getByRole('button', { name: /Add an arrivals board/ })).toHaveCount(0);

  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Recover lost commits…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Recover lost commits' });
  // The sample also has a commit from a branch deleted before it was merged.
  await expect(dialog.locator('.recover-list > li')).toHaveCount(2);
  await expect(dialog).toContainText('Last on spike/big-font');
  const undone = dialog.locator('.recover-list > li', { hasText: 'Add an arrivals board' });
  await expect(undone).toContainText('Last on main');
  await dialog.screenshot({ path: 'test-results/recover-lost-commits.png' });
  await undone.getByRole('button', { name: /^Create branch at / }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('recovered/arrivals');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Current branch', { exact: true })).toContainText(
    'recovered/arrivals',
  );
  await expect(page.getByRole('button', { name: /Add an arrivals board/ })).toBeVisible();

  // It is on a branch again, so it is no longer lost; the deleted branch's commit still is.
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Recover lost commits…' }).click();
  await expect(dialog.locator('.recover-list > li')).toHaveCount(1);
  await expect(dialog).not.toContainText('Add an arrivals board');
});
