import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

const mutations = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as any).__gitkittenTest.mutations);
const oid = (value: number) => value.toString(16).padStart(40, '0');

const commitMenu = async (page: import('@playwright/test').Page, subject: RegExp) => {
  await page.getByRole('button', { name: subject }).click({ button: 'right' });
  return page.getByRole('menu');
};

test('cherry-picks a commit to a chosen branch, like GitHub Desktop', async ({ page }) => {
  await openWorkspace(page);
  const menu = await commitMenu(page, /Add live departure status/);
  await menu.getByRole('menuitem', { name: 'Cherry-pick commit…' }).click();
  await expect(menu).toBeHidden();
  const dialog = page.getByRole('dialog', { name: 'Cherry-pick 1 commit to a branch' });
  const pick = dialog.getByRole('button', { name: /^Cherry-pick 1 commit/ });
  await expect(pick).toBeDisabled();
  // Only local branches are offered.
  await expect(dialog.getByRole('option', { name: /origin\// })).toHaveCount(0);
  await dialog.getByRole('option', { name: /^main/ }).click();
  await expect(dialog).toContainText('the current branch');
  await dialog.getByRole('button', { name: 'Cherry-pick 1 commit to main' }).click();
  await expect(dialog).toBeHidden();
  expect(await mutations(page)).toEqual([{ action: 'cherry_pick', value: oid(99) }]);
});

test('cherry-picking to another branch switches to it first', async ({ page }) => {
  await openWorkspace(page, { noChanges: true });
  const menu = await commitMenu(page, /Add live departure status/);
  await menu.getByRole('menuitem', { name: 'Cherry-pick commit…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cherry-pick 1 commit to a branch' });
  await dialog.getByRole('option', { name: /feature\/flight-board/ }).click();
  await expect(dialog).toContainText('switch to feature/flight-board');
  await dialog
    .getByRole('button', { name: 'Cherry-pick 1 commit to feature/flight-board' })
    .click();
  await expect(dialog).toBeHidden();
  expect(await mutations(page)).toEqual([
    { action: 'cherry_pick', value: oid(99), target: 'feature/flight-board' },
  ]);
});

test('cherry-picking to another branch asks for changes to be committed first', async ({
  page,
}) => {
  await openWorkspace(page);
  const menu = await commitMenu(page, /Add live departure status/);
  await menu.getByRole('menuitem', { name: 'Cherry-pick commit…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cherry-pick 1 commit to a branch' });
  await dialog.getByRole('option', { name: /feature\/flight-board/ }).click();
  await expect(dialog).toContainText(
    'Commit or stash your changes before switching to feature/flight-board.',
  );
  await expect(
    dialog.getByRole('button', { name: 'Cherry-pick 1 commit to feature/flight-board' }),
  ).toBeDisabled();
});

test('cherry-picks to a new branch made in the dialog', async ({ page }) => {
  await openWorkspace(page, { noChanges: true });
  const menu = await commitMenu(page, /Add live departure status/);
  await menu.getByRole('menuitem', { name: 'Cherry-pick commit…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cherry-pick 1 commit to a branch' });
  // What the filter holds becomes the new branch's name.
  await dialog.getByRole('textbox', { name: 'Filter branches' }).fill('hot fix');
  await dialog.getByRole('button', { name: 'New branch' }).click();
  const name = dialog.getByRole('textbox', { name: 'Name' });
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('hot fix');
  await expect(dialog).toContainText('Will be created as hot-fix.');

  await name.fill('main');
  await expect(dialog).toContainText('A branch named main already exists.');
  await expect(dialog.getByRole('button', { name: 'Cherry-pick 1 commit to main' })).toBeDisabled();

  // Back to the list keeps the name typed so far.
  await name.fill('hot-fix');
  await dialog.getByRole('button', { name: 'Choose an existing branch' }).click();
  await dialog.getByRole('button', { name: 'New branch' }).click();
  await expect(name).toHaveValue('hot-fix');
  await expect(dialog).toContainText('This will create hot-fix from main');
  await name.press('Enter');
  await expect(dialog).toBeHidden();
  const [request] = await mutations(page);
  expect(request).toMatchObject({ action: 'cherry_pick', value: oid(99), target: 'hot-fix' });
  expect(request.base).toMatch(/^[0-9a-f]{40}$/);
});

test('cherry-pick is unavailable for merge commits', async ({ page }) => {
  await openWorkspace(page);
  for (const subject of [
    /Merge branch ‘fix\/passenger-routing’/,
    /Merge branch ‘feature\/flight-board’/,
  ]) {
    const menu = await commitMenu(page, subject);
    await expect(menu.getByRole('menuitem', { name: 'Cherry-pick commit…' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  }
});

test('a conflicting cherry-pick opens the resolution panel and can continue', async ({ page }) => {
  await openWorkspace(page, { mode: 'conflict' });
  const menu = await commitMenu(page, /Add live departure status/);
  await menu.getByRole('menuitem', { name: 'Cherry-pick commit…' }).click();
  await page.getByRole('option', { name: /^main/ }).click();
  await page.getByRole('button', { name: 'Cherry-pick 1 commit to main' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('alert')).toContainText('CONFLICT');
  const notice = page.locator('.operation-notice');
  await expect(notice).toContainText('Cherry-pick in progress');
  await expect(notice.getByRole('button', { name: 'Continue cherry-pick' })).toBeDisabled();
  await page
    .locator('.change-item', { hasText: 'src/Gate.tsx' })
    .getByRole('button', { name: 'Mark resolved', exact: true })
    .click();
  await notice.getByRole('button', { name: 'Continue cherry-pick' }).click();
  await expect(notice).toBeHidden();
  expect((await mutations(page)).map((m: { action: string }) => m.action)).toEqual([
    'cherry_pick',
    'stage',
    'operation_continue',
  ]);
});

test('rebases the current branch onto another branch after a history warning', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByLabel('Actions for feature/flight-board').click();
  await page.getByRole('menuitem', { name: 'Rebase main onto feature/flight-board…' }).click();
  await expect(page.getByRole('dialog')).toContainText('Force push (with lease)');
  await page.getByRole('button', { name: 'Confirm' }).click();
  expect(await mutations(page)).toEqual([
    { action: 'rebase', value: 'refs/heads/feature/flight-board' },
  ]);
});

test('an in-progress rebase can be skipped or aborted from the changes panel', async ({ page }) => {
  await openWorkspace(page, { operation: 'rebase' });
  const notice = page.locator('.operation-notice');
  await expect(notice).toContainText('Rebase in progress');
  await expect(page.getByRole('textbox', { name: 'Commit summary' })).toBeDisabled();
  await notice.getByRole('button', { name: 'Skip commit' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(notice).toBeHidden();
  await page.evaluate(() => ((window as any).__gitkittenTest.operation = 'rebase'));
  await page.getByRole('button', { name: 'Refresh repository' }).click();
  await notice.getByRole('button', { name: 'Abort' }).click();
  await expect(page.getByRole('dialog')).toContainText('git rebase --abort');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(notice).toBeHidden();
  expect(await mutations(page)).toEqual([
    { action: 'operation_skip' },
    { action: 'operation_abort' },
  ]);
});

test('operations GitKitten cannot resume point to the terminal', async ({ page }) => {
  await openWorkspace(page, { operation: 'am' });
  const notice = page.locator('.operation-notice');
  await expect(notice).toContainText('Complete or abort this operation in your terminal.');
  await expect(notice.getByRole('button')).toHaveCount(0);
});

/** Hold Git, then the refresh after it, until the test releases each. */
const holdOperation = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const state = (window as any).__gitkittenTest;
    state.mutateHold = new Promise((resolve) => (state.releaseMutation = resolve));
  });
const finishGit = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const state = (window as any).__gitkittenTest;
    state.refreshHold = new Promise((resolve) => (state.releaseRefresh = resolve));
    state.commands = [];
    state.releaseMutation();
  });
const commands = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as any).__gitkittenTest.commands as string[]);

test('a merge shows what it is doing until its result is on screen', async ({ page }) => {
  await openWorkspace(page);
  await holdOperation(page);
  await page.getByLabel('Current branch', { exact: true }).click();
  await page.getByRole('button', { name: 'Choose a branch to merge into main' }).click();
  const dialog = page.getByRole('dialog', { name: 'Merge into main' });
  await dialog.getByRole('option', { name: /feature\/flight-board/ }).click();
  await dialog.getByRole('button', { name: 'Merge feature/flight-board into main' }).click();
  // The dialog makes way at once, and nothing half merged is read meanwhile.
  await expect(dialog).toBeHidden();
  const working = page.locator('.toast.working');
  await expect(working).toHaveText('Merging feature/flight-board into main…');
  await expect(page.locator('.status-bar')).toContainText('Merging feature/flight-board');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/merge-working.png' });
  await page.evaluate(async () => {
    const state = (window as any).__gitkittenTest;
    state.commands = [];
    await state.emitRepositoryChange();
    await new Promise((resolve) => setTimeout(resolve, 600));
  });
  expect(await commands(page)).not.toContain('repository');
  // Git is done, but the old state is still shown: it keeps saying so.
  await finishGit(page);
  await expect.poll(() => commands(page)).toContain('repository');
  await expect(working).toBeVisible();
  await expect(page.locator('.toast.success')).toHaveCount(0);
  await page.evaluate(() => (window as any).__gitkittenTest.releaseRefresh());
  await expect(page.locator('.toast.success')).toContainText('Merged feature/flight-board.');
  await expect(working).toHaveCount(0);
});

test('conflicts are announced together with the files to resolve', async ({ page }) => {
  await openWorkspace(page, { mode: 'conflict' });
  await holdOperation(page);
  const menu = await commitMenu(page, /Add live departure status/);
  await menu.getByRole('menuitem', { name: 'Cherry-pick commit…' }).click();
  await page.getByRole('option', { name: /^main/ }).click();
  await page.getByRole('button', { name: 'Cherry-pick 1 commit to main' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('.toast.working')).toContainText('Cherry-picking');
  await finishGit(page);
  await expect.poll(() => commands(page)).toContain('repository');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.evaluate(() => (window as any).__gitkittenTest.releaseRefresh());
  await expect(page.getByRole('alert')).toContainText('CONFLICT');
  await expect(page.locator('.operation-notice')).toContainText('Cherry-pick in progress');
  await expect(page.locator('.toast.working')).toHaveCount(0);
});
