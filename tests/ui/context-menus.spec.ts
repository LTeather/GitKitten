import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

const mutations = (page: Page) => page.evaluate(() => (window as any).__gitkittenTest.mutations);
const oid = (value: number) => value.toString(16).padStart(40, '0');

test('the commit menu is keyboard operable and returns focus when closed', async ({ page }) => {
  await openWorkspace(page);
  const row = page.getByRole('button', { name: /Add live departure status/ });
  await row.click({ button: 'right' });
  const menu = page.getByRole('menu', { name: `Actions for commit ${oid(99).slice(0, 7)}` });
  await expect(menu.getByRole('menuitem', { name: 'Create branch from commit…' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Create tag…' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(menu.getByRole('menuitem', { name: 'View on GitHub' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(row).toBeFocused();
  // Right-clicking also selects the commit, like a left click.
  await expect(page.getByRole('heading', { name: 'Commit details' })).toBeVisible();

  await row.click({ button: 'right' });
  await page.mouse.click(5, 5);
  await expect(menu).toBeHidden();
});

test('creates a branch or tag at a commit and checks out or reverts it', async ({ page }) => {
  await openWorkspace(page);
  const open = async (item: string) => {
    await page
      .getByRole('button', { name: /Add live departure status/ })
      .click({ button: 'right' });
    await page.getByRole('menuitem', { name: item }).click();
  };
  await open('Create branch from commit…');
  await expect(page.getByRole('dialog')).toContainText(`Create branch from ${oid(99).slice(0, 7)}`);
  await page.getByRole('dialog').getByRole('textbox').fill('hotfix/gates');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('radio', { name: /Bring my changes/ }).check();
  await page.getByRole('button', { name: 'Switch branch', exact: true }).click();
  await open('Create tag…');
  await page.getByRole('dialog').getByRole('textbox').fill('v0.9.0');
  await page.getByRole('button', { name: 'Continue' }).click();
  await open('Revert changes in commit…');
  await expect(page.getByRole('dialog')).toContainText('undoes');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await open('Check out commit…');
  await expect(page.getByRole('dialog')).toContainText('detached HEAD');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await page.getByRole('radio', { name: /Bring my changes/ }).check();
  await page.getByRole('button', { name: 'Switch branch', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await mutations(page)).toEqual([
    { action: 'branch_create', value: 'hotfix/gates', base: oid(99), changes: 'move' },
    { action: 'tag_create', value: 'v0.9.0', base: oid(99) },
    { action: 'revert', value: oid(99) },
    { action: 'checkout_detached', value: oid(99), changes: 'move' },
  ]);
});

test('branch labels in the graph open the branch menu', async ({ page }) => {
  await openWorkspace(page);
  await page
    .locator('.commit-row .ref-label', { hasText: 'feature/flight-board' })
    .click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Actions for feature/flight-board' });
  await menu.getByRole('menuitem', { name: 'Check out feature/flight-board' }).click();
  await page.getByRole('radio', { name: /Bring my changes/ }).check();
  await page.getByRole('button', { name: 'Switch branch', exact: true }).click();
  await expect(page.getByLabel('Current branch', { exact: true })).toContainText(
    'feature/flight-board',
  );
  expect(await mutations(page)).toEqual([
    { action: 'checkout', value: 'feature/flight-board', changes: 'move' },
  ]);
});

test('copies a commit SHA to the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openWorkspace(page);
  await page.getByRole('button', { name: /Add live departure status/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy SHA' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Copied the commit SHA.' }),
  ).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(oid(99));
});

test('right-clicking a branch in the dropdown opens its menu, including remote deletion', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Current branch', { exact: true }).click();
  await page
    .getByRole('listbox', { name: 'Branches' })
    .getByRole('option', { name: 'feature/flight-board' })
    .click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Actions for feature/flight-board' });
  await expect(menu.getByRole('menuitem', { name: 'Delete branch…', exact: true })).toBeVisible();
  await expect(page.getByRole('listbox', { name: 'Branches' })).toBeHidden();
  await page.keyboard.press('Escape');

  // A local branch and its remote share one label; the cloud icon is the remote.
  await page.getByRole('img', { name: 'Remote branch origin/main' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete branch on origin…' }).click();
  await expect(page.getByRole('dialog')).toContainText('Delete main from origin?');
  await page.getByRole('button', { name: 'Confirm' }).click();
  expect(await mutations(page)).toEqual([
    { action: 'remote_branch_delete', value: 'refs/remotes/origin/main' },
  ]);
});
