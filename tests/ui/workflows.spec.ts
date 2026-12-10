import { chooseChoice } from './choice';
import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

// Publishing, pull request shortcuts, CI checks, rewriting commits, force push
// with lease and drag and drop, against the browser sandbox. The large-file
// warning uses the mocked desktop bridge, which can report big files.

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
async function syncMenu(page: Page, item: string) {
  await page.locator('.sync-menu > summary').click();
  await page.locator('.sync-menu').getByRole('button', { name: item }).click();
}
/** Commit everything in Changes, leaving a clean working tree. */
async function commitAll(page: Page, summary: string) {
  await page.getByRole('tab', { name: /^Changes/ }).click();
  await page.getByRole('textbox', { name: 'Commit summary' }).fill(summary);
  await page.getByRole('button', { name: /^Commit \d+ files? to / }).click();
  await expect(page.getByRole('textbox', { name: 'Commit summary' })).toBeEmpty();
}

test('publishes a new repository to GitHub', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /New repository/ }).click();
  const create = page.getByRole('dialog', { name: 'New repository' });
  await create.getByRole('textbox', { name: 'Name' }).fill('what?');
  await expect(create.getByRole('alert')).toHaveText('A folder cannot have this name.');
  await create.getByRole('textbox', { name: 'Name' }).fill('new-project');
  await create.getByRole('button', { name: 'Choose…' }).click();
  await create.getByRole('button', { name: '.gitignore' }).click();
  await page.getByRole('menuitemradio', { name: 'Node' }).click();
  await create.getByRole('button', { name: 'Licence' }).click();
  await page.getByRole('menuitemradio', { name: 'MIT License' }).click();
  await expect(create).toContainText('/sandbox/projects/new-project');
  await page.screenshot({ path: 'test-results/new-repository.png' });
  await create.getByRole('button', { name: 'Create repository' }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  for (const name of ['README.md', '.gitignore', 'LICENSE'])
    await expect(page.locator('.changes-files')).toContainText(name);
  await commitAll(page, 'Initial commit');
  await expect(sync(page)).toContainText('Publish repository');
  await sync(page).click();
  const dialog = page.getByRole('dialog', { name: 'Publish repository' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue(/^new-project/);
  await dialog.getByRole('textbox', { name: 'Name' }).fill('flight-log');
  await dialog.getByRole('textbox', { name: 'Description' }).fill('Notes from the tower');
  await dialog.getByRole('button', { name: 'Publish repository' }).click();
  await expect(toast(page, 'Published to demo-kitten/flight-log.')).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(sync(page)).toContainText('Fetch origin');
  expect(errors).toEqual([]);
});

test('opens the pull request form from the branch menu and shows CI checks', async ({ page }) => {
  await openSample(page);
  // The default branch has nothing to propose.
  await page.locator('.sync-menu > summary').click();
  await expect(page.getByRole('button', { name: 'Create pull request' })).toBeDisabled();
  await page.keyboard.press('Escape');

  await page.getByLabel('Current branch', { exact: true }).click();
  await page.getByRole('option', { name: 'fix/passenger-routing', exact: true }).click();
  await page.getByRole('radio', { name: /Bring my changes/ }).check();
  await page.getByRole('button', { name: 'Switch branch', exact: true }).click();
  await expect(page.getByLabel('Current branch', { exact: true })).toContainText(
    'fix/passenger-routing',
  );
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page
    .locator('.branch-row', { hasText: 'fix/passenger-routing' })
    .first()
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Create pull request…' }).click();
  await expect(page.locator('.pr-form')).toContainText('fix/passenger-routing');
  await page.locator('.pr-form').getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Light up the gates' }).click();
  const checks = page.getByRole('list', { name: 'Checks' });
  await expect(checks).toContainText('build');
  await expect(checks.getByRole('img', { name: 'In progress' })).toBeVisible();
  // Unresolved review threads have a summary of their own beside it.
  await expect(page.locator('.check-summary', { hasText: 'in progress' })).toHaveText(
    '1 in progress',
  );
});

test('squashes an unpushed commit into the one before it', async ({ page }) => {
  const errors = await openSample(page);
  await commitAll(page, 'Board tweaks');
  await page.getByRole('button', { name: /Add an arrivals board/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Squash, reorder or drop…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rewrite commits on main' });
  const list = dialog.getByRole('list', { name: 'Commits to rewrite' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  // Squashing the oldest has nothing to fold into.
  await chooseChoice(
    dialog.getByRole('button', { name: 'Action for Add an arrivals board' }),
    'squash',
  );
  await expect(dialog.getByRole('alert')).toContainText('first kept commit');
  await chooseChoice(
    dialog.getByRole('button', { name: 'Action for Add an arrivals board' }),
    'pick',
  );
  await chooseChoice(dialog.getByRole('button', { name: 'Action for Board tweaks' }), 'fixup');
  await dialog.getByRole('button', { name: 'Rewrite commits' }).click();
  await expect(toast(page, 'Rewrote the commits.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Board tweaks/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Add an arrivals board/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('force pushes with a lease once the branch has diverged', async ({ page }) => {
  await openSample(page);
  await syncMenu(page, 'Fetch origin');
  await expect(sync(page)).toContainText('Pull origin');
  await page.locator('.sync-menu > summary').click();
  await page.getByRole('button', { name: 'Force push (with lease)…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Force push?' });
  await expect(dialog).toContainText('is still at');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(toast(page, 'Force pushed to remote.')).toBeVisible();
  await expect(sync(page)).toContainText('Fetch origin');
});

test('drags a commit or a branch onto the current branch', async ({ page }) => {
  await openSample(page);
  const target = page.locator('.branch-drop');
  await page.getByRole('button', { name: /Show live departure status/ }).dragTo(target);
  const dialog = page.getByRole('dialog', { name: 'Cherry-pick commit?' });
  await expect(dialog).toContainText('Show live departure status');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.locator('.branch-row', { hasText: 'fix/passenger-routing' }).first().dragTo(target);
  await expect(page.getByRole('dialog', { name: 'Merge branch?' })).toContainText(
    'Merge fix/passenger-routing into main?',
  );
});

test('drops a commit on another branch to cherry-pick it there', async ({ page }) => {
  await openSample(page);
  const html = page.locator('html');
  const commit = page.getByRole('button', { name: /Show live departure status/ });
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  const row = page.locator('.branch-row', { hasText: 'feature/flight-board' }).first();

  // While a commit is dragged, the branches that take it glow like the current branch.
  await commit.hover();
  await page.mouse.down();
  await page.mouse.move(700, 400, { steps: 4 });
  await expect(html).toHaveAttribute('data-dragging', 'commit');
  await expect(row).toHaveCSS('animation-name', 'drop-hint');
  await page.mouse.up();
  await expect(html).not.toHaveAttribute('data-dragging');

  await commit.dragTo(row);
  const dialog = page.getByRole('dialog', { name: 'Cherry-pick 1 commit to a branch' });
  await expect(dialog.getByRole('option', { name: /feature\/flight-board/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await dialog.getByRole('button', { name: 'Close dialog' }).click();

  // A local branch's label in the history takes it too.
  const label = page.locator(".ref-label[data-ref='refs/heads/fix/passenger-routing']").first();
  await commit.dragTo(label);
  await expect(dialog.getByRole('option', { name: /fix\/passenger-routing/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('drags several picked commits together', async ({ page }) => {
  await openSample(page);
  // The history lists newest first: the badge came before the queueing fix.
  const older = page.getByRole('button', { name: /Add a flight status badge/ });
  const newer = page.getByRole('button', { name: /Stop passengers queueing at security/ });
  await older.click();
  await newer.click({ modifiers: ['ControlOrMeta'] });
  await expect(page.locator('.commit-row.picked')).toHaveCount(2);

  // Onto another branch: the dialog opens for both, with that branch chosen.
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  const row = page.locator('.branch-row', { hasText: 'fix/passenger-routing' }).first();
  await newer.dragTo(row);
  const dialog = page.getByRole('dialog', { name: 'Cherry-pick 2 commits to a branch' });
  await expect(dialog.getByRole('option', { name: /fix\/passenger-routing/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await dialog.getByRole('button', { name: 'Close dialog' }).click();

  // Onto the current branch: it asks, oldest first, as the picked commits' menu does.
  await newer.dragTo(page.locator('.branch-drop'));
  const confirm = page.getByRole('dialog', { name: 'Cherry-pick 2 commits?' });
  const [first, second] = await Promise.all(
    [older, newer].map((commit) =>
      commit.evaluate((node) => node.getAttribute('data-oid')!.slice(0, 7)),
    ),
  );
  await expect(confirm).toContainText(`oldest first: ${first}, ${second}`);
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.commit-row.picked')).toHaveCount(2);
});

test('warns before committing a file GitHub will reject', async ({ page }) => {
  await openWorkspace(page, { largeFiles: [{ path: 'README.md', size: 150 * 1024 * 1024 }] });
  await page.getByRole('textbox', { name: 'Commit summary' }).fill('Add the recording');
  await page.getByRole('button', { name: /^Commit \d+ files? to main/ }).click();
  const warning = page.getByRole('alert').filter({ hasText: 'GitHub will reject these files' });
  await expect(warning).toContainText('README.md');
  await expect(warning).toContainText('150 MB');
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toEqual([]);
  await warning.getByRole('button', { name: 'Commit anyway' }).click();
  await expect(warning).toBeHidden();
  const mutations = await page.evaluate(() => (window as any).__gitkittenTest.mutations);
  expect(mutations[0]).toMatchObject({ action: 'commit_selected', value: 'Add the recording' });
});
