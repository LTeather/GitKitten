import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

const mutations = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as any).__gitkittenTest.mutations);
const oid = (value: number) => value.toString(16).padStart(40, '0');

test('cherry-picks a selected commit after confirmation', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  await page.getByRole('button', { name: 'Cherry-pick onto main' }).click();
  await expect(page.getByRole('dialog')).toContainText('as a new commit on main');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await mutations(page)).toEqual([{ action: 'cherry_pick', value: oid(99) }]);
});

test('cherry-pick is unavailable for merge commits and the branch tip', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: /Merge branch ‘fix\/passenger-routing’/ }).click();
  await expect(page.getByRole('button', { name: 'Cherry-pick onto main' })).toBeDisabled();
  await page.getByRole('button', { name: /Merge branch ‘feature\/flight-board’/ }).click();
  await expect(page.getByRole('button', { name: 'Cherry-pick onto main' })).toBeDisabled();
});

test('a conflicting cherry-pick opens the resolution panel and can continue', async ({ page }) => {
  await openWorkspace(page, { mode: 'conflict' });
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  await page.getByRole('button', { name: 'Cherry-pick onto main' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('alert')).toContainText('CONFLICT');
  const notice = page.locator('.operation-notice');
  await expect(notice).toContainText('cherry-pick in progress');
  await expect(notice.getByRole('button', { name: 'Continue cherry-pick' })).toBeDisabled();
  await page
    .locator('.change-item', { hasText: 'src/Gate.tsx' })
    .getByTitle('Mark resolved')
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
  await page.getByLabel('Actions for feature/flight-board').click();
  await page.getByRole('button', { name: 'Rebase current onto this' }).click();
  await expect(page.getByRole('dialog')).toContainText('does not force-push');
  await page.getByRole('button', { name: 'Confirm' }).click();
  expect(await mutations(page)).toEqual([
    { action: 'rebase', value: 'refs/heads/feature/flight-board' },
  ]);
});

test('an in-progress rebase can be skipped or aborted from the changes panel', async ({ page }) => {
  await openWorkspace(page, { operation: 'rebase' });
  const notice = page.locator('.operation-notice');
  await expect(notice).toContainText('rebase in progress');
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
