import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('checkboxes select full files without staging, then commit summary and description', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByRole('checkbox', { name: 'Include README.md in commit', exact: true }).uncheck();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toEqual([]);
  await page.getByRole('textbox', { name: 'Filter changed files' }).fill('FlightBoard');
  await expect(page.locator('.change-item')).toHaveCount(1);
  await page.getByRole('textbox', { name: 'Filter changed files' }).clear();
  await page.getByRole('textbox', { name: 'Commit summary' }).fill('Update the flight board');
  await page
    .getByRole('textbox', { name: 'Commit description' })
    .fill('Keep departure details in sync.');
  await page.getByRole('button', { name: 'Commit 3 files to main', exact: true }).click();
  const mutations = await page.evaluate(() => (window as any).__gitkittenTest.mutations);
  expect(mutations).toHaveLength(1);
  expect(mutations[0]).toMatchObject({
    action: 'commit_selected',
    value: 'Update the flight board\n\nKeep departure details in sync.',
  });
  expect(mutations[0].paths).not.toContain('README.md');
  await expect(
    page.getByRole('checkbox', { name: 'Include README.md in commit', exact: true }),
  ).not.toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Commit summary' })).toBeEmpty();
});

test('sync action reflects pending commits and branch selection uses checkout', async ({
  page,
}) => {
  await openWorkspace(page, { ahead: 3, behind: 0 });
  await expect(page.getByRole('button', { name: /Push origin/ })).toContainText(
    '3 commits to push',
  );
  await page.getByRole('button', { name: /Push origin/ }).click();
  await expect(page.getByRole('button', { name: /Fetch origin/ })).toBeVisible();
  await page.getByLabel('Current branch', { exact: true }).click();
  await page.getByRole('option', { name: 'feature/flight-board', exact: true }).click();
  await page.getByRole('radio', { name: /Bring my changes/ }).check();
  await page.getByRole('button', { name: 'Switch branch', exact: true }).click();
  await expect(page.getByLabel('Current branch', { exact: true })).toContainText(
    'feature/flight-board',
  );
  await expect(page.locator('.branch-picker')).not.toHaveAttribute('open');
  const mutations = await page.evaluate(() => (window as any).__gitkittenTest.mutations);
  expect(mutations).toContainEqual({
    action: 'checkout',
    value: 'feature/flight-board',
    changes: 'move',
  });
});

test('menus close after choosing a repository or sync action, on outside clicks and Escape', async ({
  page,
}) => {
  await openWorkspace(page, { ahead: 0, behind: 0 });
  const picker = page.locator('.repo-picker');
  await picker.locator('summary').click();
  await picker.getByRole('button', { name: 'cat Uncommitted changes' }).click();
  await expect(picker).not.toHaveAttribute('open');
  await picker.locator('summary').click();
  await page.keyboard.press('Escape');
  await expect(picker).not.toHaveAttribute('open');
  await picker.locator('summary').click();
  await page.getByRole('heading', { name: 'Commit history' }).click();
  await expect(picker).not.toHaveAttribute('open');
  await page.getByLabel('Sync options').click();
  await page
    .locator('.sync-menu')
    .getByRole('button', { name: 'Fetch origin', exact: true })
    .click();
  await expect(page.locator('.sync-menu')).not.toHaveAttribute('open');
});
