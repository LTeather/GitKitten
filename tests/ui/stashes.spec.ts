import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('a branch stash opens a file preview and restores through one clear action', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'WIP: a quieter terminal', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Stashed changes' });
  await expect(dialog).toContainText('2 changed files');
  await expect(dialog.getByRole('button', { name: 'Apply', exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Delete stash', exact: true })).toBeVisible();
  // Files are in path order, so saved-new.txt comes before src/Settings.tsx.
  await expect(dialog.getByRole('region', { name: 'File diff' })).toContainText('Saved new file');
  await dialog.getByRole('button', { name: 'Split diff', exact: true }).hover();
  await expect(dialog.getByRole('tooltip')).toHaveText('Split diff');
  await dialog.getByRole('button', { name: /src\/Settings.tsx/ }).click();
  await expect(dialog.getByRole('region', { name: 'File diff' })).toContainText('After');
  const picker = (await dialog.locator('.stash-picker').boundingBox())!;
  const arrow = (await dialog
    .locator('.stash-picker .appearance-trigger > svg:last-child')
    .boundingBox())!;
  expect(picker.x + picker.width - arrow.x - arrow.width).toBeGreaterThanOrEqual(10);
  expect(picker.x + picker.width - arrow.x - arrow.width).toBeLessThanOrEqual(16);
  await page.screenshot({ path: 'test-results/stash-preview.png' });
  await dialog.getByRole('button', { name: 'Restore changes', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'WIP: a quieter terminal', exact: true }),
  ).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toEqual([
    { action: 'stash_pop', value: 'stash@{0}', expected: 'a'.repeat(40) },
  ]);
});

test('deleting a stash requires confirmation and cancelling keeps it', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: /^Stashed changes/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Stashed changes' });
  await dialog.getByRole('button', { name: 'Delete stash', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Permanently delete');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toEqual([]);
  await dialog.getByRole('button', { name: 'Delete stash', exact: true }).click();
  await dialog.getByRole('button', { name: 'Delete stash', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /^Stashed changes/ })).toHaveCount(0);
});

test('failed restore keeps the stash preview and explains the conflict', async ({ page }) => {
  await openWorkspace(page, { mode: 'stash-conflict' });
  await page.getByRole('button', { name: /^Stashed changes/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Stashed changes' });
  await dialog.getByRole('button', { name: 'Restore changes', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('CONFLICT');
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.getByRole('button', { name: /^Stashed changes/ })).toBeVisible();
});

test('a stale file diff cannot replace the selected stash file', async ({ page }) => {
  await openWorkspace(page, { stashDiffDelay: 700 });
  await page.getByRole('button', { name: /^Stashed changes/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Stashed changes' });
  await dialog.getByRole('button', { name: /saved-new.txt/ }).click();
  await expect(dialog.getByRole('region', { name: 'File diff' })).toContainText('Saved new file');
  // Give the deliberately delayed request time to finish after the new selection.
  await page.waitForTimeout(850);
  await expect(dialog.getByRole('region', { name: 'File diff' })).toContainText('Saved new file');
});
