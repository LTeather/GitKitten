import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

const mutations = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as any).__gitkittenTest.mutations);
const oid = (value: number) => value.toString(16).padStart(40, '0');

const commitMenu = async (page: import('@playwright/test').Page, subject: RegExp) => {
  await page.getByRole('button', { name: subject }).click({ button: 'right' });
  return page.getByRole('menu');
};

test('cherry-picks a commit from its right-click menu after confirmation', async ({ page }) => {
  await openWorkspace(page);
  const menu = await commitMenu(page, /Add live departure status/);
  await menu.getByRole('menuitem', { name: 'Cherry-pick commit…' }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByRole('dialog')).toContainText('as a new commit on main');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await mutations(page)).toEqual([{ action: 'cherry_pick', value: oid(99) }]);
});

test('cherry-pick is unavailable for merge commits and the branch tip', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Confirm' }).click();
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
  await page.getByRole('tab', { name: 'Branches', exact: true }).click();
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
