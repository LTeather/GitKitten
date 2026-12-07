import { expect, test, type Page } from '@playwright/test';
import { chooseChoice } from './choice';
import { openWorkspace } from './workspace';

const mutations = (page: Page) => page.evaluate(() => (window as any).__gitkittenTest.mutations);
async function openSample(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
}
const diffOf = (page: Page) => page.getByRole('region', { name: 'File diff' });

test('the command palette runs actions, switches branches and opens repositories', async ({
  page,
}) => {
  await openSample(page);
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  const input = palette.getByRole('combobox');
  await page.keyboard.press('Control+k');
  await expect(input).toBeFocused();
  await expect(palette.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await input.fill('bran');
  await page.screenshot({ path: 'test-results/command-palette.png' });

  await input.fill('nothing like this');
  await expect(palette).toContainText('Nothing matches');
  await input.fill('keyboard');
  await page.keyboard.press('Enter');
  await expect(palette).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');

  // Switching goes through the same question about uncommitted changes.
  await page.keyboard.press('Control+k');
  await input.fill('passenger');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Switch branch', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+k');
  await input.fill('runway');
  await expect(palette.getByRole('option', { name: /runway-tools/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('.repo-picker summary strong')).toHaveText('runway-tools');
});

test('finds text in a diff, on either side and in lines that are not rendered', async ({
  page,
}) => {
  await openWorkspace(page, { mode: 'syntax-preview' });
  await page.getByRole('button', { name: 'src/Settings.tsx', exact: true }).click();
  const diff = diffOf(page);
  await page.keyboard.press('Control+f');
  const input = diff.getByRole('textbox', { name: 'Find in this diff' });
  await expect(input).toBeFocused();
  await input.fill('TITLE');
  await expect(diff.locator('.find-status')).toHaveText('1 of 3');
  await expect(diff.locator('.find-match')).toHaveCount(3);
  await page.keyboard.press('Enter');
  await expect(diff.locator('.find-status')).toHaveText('2 of 3');
  await page.screenshot({ path: 'test-results/find-in-diff.png' });
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Shift+Enter');
  await expect(diff.locator('.find-status')).toHaveText('3 of 3');
  // Diff signs are not part of the text.
  await input.fill('+const');
  await expect(diff.locator('.find-status')).toHaveText('No matches');

  // The search carries over to the next file, here a new one.
  await input.fill('panel');
  await page.getByRole('button', { name: 'src/Panel.tsx', exact: true }).click();
  await expect(diff.locator('.find-status')).toHaveText('2 found');
  await diff.getByRole('button', { name: 'Next match' }).click();
  await expect(diff.locator('.find-current')).toHaveText('Panel');
  await input.press('Escape');
  await expect(input).toBeHidden();
  await expect(diff.locator('.find-match')).toHaveCount(0);

  await page.evaluate(() => ((window as any).__gitkittenTest.largeDiff = true));
  await page.getByRole('button', { name: 'src/Settings.tsx', exact: true }).click();
  await page.keyboard.press('Control+f');
  await input.fill('row43210 ');
  await expect(diff.locator('.find-status')).toHaveText('1 of 1');
  await expect(diff.locator('.find-current')).toBeInViewport();
  expect(await diff.locator('.diff-line').count()).toBeLessThan(200);
});

test('steps through changes and files from the keyboard, and between panels', async ({ page }) => {
  await openSample(page);
  const diff = diffOf(page);
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await expect(diff.locator('.diff-heading strong')).toHaveText('README.md');
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await expect(diff.locator('.diff-heading strong')).toHaveText('src/components/FlightBoard.tsx');
  const current = diff.locator('.current-change');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(current.first()).toContainText('Departures');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(current.last()).toContainText('Updated every 30 seconds');
  await page.screenshot({ path: 'test-results/current-change.png' });
  await page.keyboard.press('Alt+ArrowDown');
  await expect(current.first()).toContainText('Departures');
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await expect(diff.locator('.diff-heading strong')).toHaveText('README.md');

  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  await page.keyboard.press('Control+3');
  await expect(tab('Branches')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Control+5');
  await expect(page.getByRole('heading', { name: 'GitHub', exact: true })).toBeVisible();
  await page.keyboard.press('Control+1');
  await expect(page.getByRole('textbox', { name: 'Commit summary' })).toBeVisible();
  await page.keyboard.press('Control+2');
  await expect(diff).toBeHidden();
});

test('cleans up merged branches, leaving risky ones unticked, and undoes it', async ({ page }) => {
  await openSample(page);
  // A branch without commits of its own has nothing that main lacks.
  const switching = page.getByRole('dialog', { name: 'Switch branch', exact: true });
  await page.keyboard.press('Control+Shift+n');
  await page.getByRole('dialog', { name: 'Create branch' }).getByRole('textbox').fill('old-idea');
  await page.keyboard.press('Control+Enter');
  await switching.getByRole('button', { name: 'Switch branch', exact: true }).click();
  await expect(switching).toBeHidden();
  await page.getByLabel('Current branch', { exact: true }).click();
  await page.getByRole('option', { name: /^main/ }).click();
  await expect(page.locator('.branch-picker > summary')).toContainText('main');
  await page.getByRole('tab', { name: 'Branches', exact: true }).click();
  await page.getByRole('button', { name: 'Clean up branches' }).click();
  const dialog = page.getByRole('dialog', { name: 'Clean up branches' });
  const merged = dialog.getByRole('checkbox', { name: 'Delete old-idea' });
  await expect(merged).toBeChecked();
  await expect(dialog).toContainText('Merged into main');
  await dialog.getByRole('button', { name: 'Delete 1 branch' }).click();
  await expect(dialog).toBeHidden();
  const row = page.locator('.branch-row', { hasText: 'old-idea' });
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo deletion of branch old-idea' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(row).toHaveCount(1);
});

test('warns about commits found nowhere else before deleting their branch', async ({ page }) => {
  const branch = (name: string, unmerged: number) => ({
    name,
    oid: name[0].repeat(40),
    date: '2026-01-05T10:00:00Z',
    merged: !unmerged,
    gone: !!unmerged,
    unmerged,
  });
  await openWorkspace(page, {
    staleBranches: { base: 'main', branches: [branch('done', 0), branch('squashed', 2)] },
  });
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('clean up');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Clean up branches' });
  await expect(dialog.getByRole('checkbox', { name: 'Delete squashed' })).not.toBeChecked();
  await expect(dialog.getByRole('status')).toHaveCount(0);
  await dialog.getByRole('checkbox', { name: 'Select all' }).check();
  await expect(dialog.getByRole('status')).toContainText('squashed may hold work');
  await page.screenshot({ path: 'test-results/cleanup-branches.png' });
  await dialog.getByRole('button', { name: 'Delete 2 branches' }).click();
  await expect(dialog).toBeHidden();
  expect((await mutations(page)).at(-1)).toEqual({
    action: 'branches_delete',
    branches: [
      { name: 'done', oid: 'd'.repeat(40) },
      { name: 'squashed', oid: 's'.repeat(40) },
    ],
  });
});

test('offers to stash, pull and reapply when local changes block a pull', async ({ page }) => {
  await openWorkspace(page, { blockedPull: true });
  await page.keyboard.press('Control+Shift+p');
  const dialog = page.getByRole('dialog', { name: 'Your changes are in the way' });
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: 'test-results/blocked-pull.png' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await mutations(page)).toEqual([{ action: 'pull' }]);
  await page.keyboard.press('Control+Shift+p');
  await dialog.getByRole('button', { name: 'Stash, pull and reapply' }).click();
  await expect(dialog).toBeHidden();
  expect((await mutations(page)).at(-1)).toEqual({ action: 'pull', changes: 'move' });
  await expect(page.getByText('Pulled latest changes and put yours back.')).toBeVisible();
});

test('adds ticked changes to an earlier unpushed commit', async ({ page }) => {
  await openSample(page);
  const summary = page.getByRole('textbox', { name: 'Commit summary' });
  for (const [path, message] of [
    ['src/hooks/useGates.ts', 'Add gates hook'],
    ['README.md', 'Mention the docs'],
  ]) {
    await page.getByRole('checkbox', { name: 'Select all visible files' }).setChecked(false);
    await page.getByRole('checkbox', { name: `Include ${path} in commit` }).check();
    await summary.fill(message);
    await page.getByRole('button', { name: /^Commit 1 file to / }).click();
    await expect(page.getByRole('button', { name: new RegExp(message) }).first()).toBeVisible();
  }
  await page.getByRole('checkbox', { name: 'Select all visible files' }).setChecked(false);
  await page.getByRole('checkbox', { name: 'Include src/styles/terminal.css in commit' }).check();
  const target = page.locator('.commit-row', { hasText: 'Add gates hook' });
  await target.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add selected changes to this commit…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add changes to this commit?' });
  await expect(dialog).toContainText('src/styles/terminal.css');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog).toBeHidden();
  await expect(target).toHaveCount(1);
  await target.click();
  await expect(page.locator('.historical-file')).toHaveCount(2);
  await expect(page.locator('.historical-file').last()).toContainText('terminal.css');
});

test('keeps a commit message across a restart until signing out', async ({ page }) => {
  await openWorkspace(page);
  const summary = page.getByRole('textbox', { name: 'Commit summary' });
  await summary.fill('Half a thought');
  await page.evaluate(() => sessionStorage.setItem('fixtureSignedIn', 'true'));
  await page.reload();
  await expect(summary).toHaveValue('Half a thought');
  await expect(page.locator('.app-shell')).not.toHaveAttribute('inert');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Sign in with GitHub', exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('gitkitten.drafts'))).toBeNull();
});

test('opens a folder dropped on the window, one at a time and not over a dialog', async ({
  page,
}) => {
  await openWorkspace(page);
  const drag = (event: string, paths: string[]) =>
    page.evaluate(([event, paths]) => (window as any).__gitkittenTest.dragFiles(event, paths), [
      event,
      paths,
    ] as const);
  const overlay = page.getByText('Drop a folder to open it');
  await drag('enter', ['/projects/dog']);
  await expect(overlay).toBeVisible();
  await page.screenshot({ path: 'test-results/folder-drop.png' });
  await drag('leave', []);
  await expect(overlay).toBeHidden();
  await drag('drop', ['/projects/dog', '/projects/cat']);
  await expect(page.getByText('Drop one folder at a time.').first()).toBeVisible();
  await page.keyboard.press('Control+/');
  await drag('drop', ['/projects/dog']);
  await page.keyboard.press('Escape');
  await expect(page.locator('.repo-picker summary strong')).toHaveText('cat');
  await drag('drop', ['/projects/dog']);
  await expect(page.locator('.repo-picker summary strong')).toHaveText('dog');
});

test('changes diff text size and wraps long lines', async ({ page }) => {
  await openWorkspace(page, { mode: 'syntax-preview' });
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await chooseChoice(page.getByRole('button', { name: 'Diff text size' }), '15');
  await page.getByRole('switch', { name: 'Wrap long lines' }).check();
  await page.screenshot({ path: 'test-results/diff-settings.png' });
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await page.setViewportSize({ width: 1100, height: 800 });
  const diff = diffOf(page);
  const fits = () =>
    diff
      .locator('.numbered-source, .diff-content')
      .last()
      .evaluate((node) => node.scrollWidth <= node.clientWidth);
  for (const file of ['src/Panel.tsx', 'src/Settings.tsx']) {
    await page.getByRole('button', { name: file, exact: true }).click();
    await expect(diff.locator('.diff-content')).toHaveCSS('font-size', '15px');
    await expect(diff.locator('.syntax-code').first()).toBeVisible();
    expect(await fits()).toBe(true);
    await page.screenshot({ path: `test-results/wrapped-${file.slice(4, -4)}.png` });
  }
  // Side by side, some line takes more than one row of 24px.
  await diff.getByRole('button', { name: 'Split diff' }).click();
  const heights = await diff
    .locator('.split-row')
    .evaluateAll((lines) => lines.map((line) => line.getBoundingClientRect().height));
  expect(Math.max(...heights)).toBeGreaterThan(40);
  await page.screenshot({ path: 'test-results/wrapped-split.png' });
});

test('pins repositories and branches to the top of their lists', async ({ page }) => {
  await openSample(page);
  const repositories = page.locator('.repo-picker summary');
  await repositories.click();
  await page.locator('.recent-menu-row', { hasText: 'runway-tools' }).hover();
  await page.getByRole('button', { name: 'Pin runway-tools' }).click();
  // The menu stays open and shows it once, in its own group.
  const pinned = page.getByRole('group', { name: 'Pinned repositories' });
  await expect(pinned.getByRole('button', { name: /^runway-tools/ })).toBeVisible();
  await expect(page.locator('.recent-menu-item', { hasText: 'runway-tools' })).toHaveCount(1);
  await page.screenshot({ path: 'test-results/pinned-repository.png' });
  await repositories.click();

  await page.getByLabel('Current branch', { exact: true }).click();
  await page.getByRole('option', { name: /fix\/passenger-routing/ }).hover();
  await page.getByRole('button', { name: 'Pin fix/passenger-routing' }).click();
  await expect(page.getByRole('option').first()).toContainText('fix/passenger-routing');
  await page.screenshot({ path: 'test-results/pinned-branch.png' });
  await page.getByRole('button', { name: 'Unpin fix/passenger-routing' }).click();
  await expect(page.getByRole('option').first()).toContainText('main');
});
