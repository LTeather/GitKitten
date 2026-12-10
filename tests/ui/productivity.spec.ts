import { chooseChoice } from './choice';
import { expect, test, type Page } from '@playwright/test';

async function openSample(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
}

test('diff display options preserve partial commit selections', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openSample(page);
  await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
  const diff = page.getByRole('region', { name: 'File diff' });
  const line = diff.getByRole('checkbox', { name: /Include added line/ }).first();
  await expect(line).toBeChecked();
  const label = await line.getAttribute('aria-label');
  await line.focus();
  await page.keyboard.press('Space');
  await expect(line).not.toBeChecked();
  await diff.getByRole('checkbox', { name: 'Hide whitespace' }).check();
  await expect(diff.getByRole('checkbox', { name: /Include added line/ })).toHaveCount(0);
  await chooseChoice(diff.getByRole('button', { name: 'Diff context' }), '100000');
  await expect(diff).toContainText('Return to 3 lines');
  await page.screenshot({ path: 'test-results/productivity-diff.png' });
  await diff.getByRole('checkbox', { name: 'Hide whitespace' }).uncheck();
  await chooseChoice(diff.getByRole('button', { name: 'Diff context' }), '3');
  await expect(diff.getByRole('checkbox', { name: label!, exact: true })).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('groups repositories into a workspace, opens tabs and fetches the group', async ({ page }) => {
  await openSample(page);
  await page.locator('.repo-picker summary').click();
  await page.getByRole('button', { name: 'Workspaces…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Repository workspaces' });
  await dialog.getByRole('textbox', { name: 'New workspace name' }).fill('Airport');
  await dialog.getByRole('button', { name: 'Create workspace' }).click();
  await chooseChoice(
    dialog.getByRole('button', { name: 'Add repository to workspace' }),
    '/sandbox/runway-tools',
  );
  await expect(dialog.getByRole('list', { name: 'Workspace repositories' })).toContainText(
    'runway-tools',
  );
  await dialog.getByRole('button', { name: 'Fetch workspace' }).click();
  await expect(dialog.getByRole('button', { name: 'Fetch workspace' })).toBeEnabled();
  await page.screenshot({ path: 'test-results/productivity-workspace.png' });
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.locator('.repo-picker summary').click();
  const group = page.getByRole('group', { name: 'Airport workspace' });
  await expect(group.getByRole('button', { name: /^idle-airways/ })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await page.screenshot({ path: 'test-results/productivity-workspace-menu.png' });
  await group.getByRole('button', { name: /^runway-tools/ }).click();
  await expect(page.locator('.repo-picker summary strong')).toHaveText('runway-tools');
  await page.locator('.repo-picker summary').click();
  await page
    .getByRole('group', { name: 'Airport workspace' })
    .getByRole('button', { name: /^idle-airways/ })
    .click();
  await expect(page.locator('.repo-picker summary strong')).toHaveText('idle-airways');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Activity log' }).click();
  const log = page.getByRole('dialog', { name: 'Activity log' });
  await expect(log.getByRole('list', { name: 'Git operations' }).getByRole('listitem')).toHaveCount(
    2,
  );
  await page.screenshot({ path: 'test-results/productivity-activity.png' });
  await expect(log.locator('.activity-state')).toHaveText(['Success', 'Success']);
  await expect(log.locator('.activity-repository strong')).toHaveText([
    'runway-tools',
    'idle-airways',
  ]);
  await expect(log.locator('time')).toHaveCount(2);
  await log.getByRole('button', { name: 'Clear activity' }).click();
  await expect(log).toContainText('No operations recorded yet.');
  await expect(log.getByRole('button', { name: 'Clear activity' })).toBeDisabled();
  await page.screenshot({ path: 'test-results/productivity-activity-empty.png' });
});

test('adds and removes a submodule and manages LFS patterns', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Worktrees & submodules' }).click();
  const dialog = page.getByRole('dialog', { name: 'Worktrees and submodules' });
  await dialog
    .getByRole('textbox', { name: 'Submodule URL' })
    .fill('https://github.com/kitten/runway-tools.git');
  await dialog.getByRole('textbox', { name: 'Submodule folder' }).fill('vendor/tools');
  await dialog.getByRole('button', { name: 'Add submodule', exact: true }).click();
  const modules = dialog.getByRole('list', { name: 'Submodules', exact: true });
  await expect(modules).toContainText('vendor/tools');
  await dialog.getByRole('button', { name: 'Initialize LFS for this repository' }).click();
  await dialog.getByRole('textbox', { name: 'File pattern' }).fill('*.psd');
  await dialog.getByRole('button', { name: 'Track pattern', exact: true }).click();
  await expect(dialog.getByLabel('LFS tracking patterns')).toContainText('*.psd');
  await page.screenshot({ path: 'test-results/productivity-linked.png', fullPage: true });
  await dialog.getByRole('button', { name: 'Untrack pattern', exact: true }).click();
  await expect(dialog.getByLabel('LFS tracking patterns')).not.toContainText('*.psd');
  await modules.getByRole('button', { name: 'Remove submodule vendor/tools' }).click();
  await modules.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(modules).not.toContainText('vendor/tools');
  // The sample's own submodule stays.
  await expect(modules).toContainText('vendor/runway-tools');
});

test('edits a three-way merge result and records the operation', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page
    .getByRole('button', { name: 'Stash changes including untracked files', exact: true })
    .click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page
    .locator('.branch-row', { hasText: 'feature/flight-board' })
    .first()
    .click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Merge feature/flight-board into main…', exact: true })
    .click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
  const editor = page.getByRole('region', { name: 'Conflict editor' });
  // Three-way is where the editor starts when Git has all three versions.
  await expect(editor.getByRole('button', { name: 'Conflict choices', exact: true })).toBeVisible();
  await expect(editor.getByRole('region', { name: 'base version', exact: true })).toBeVisible();
  for (const side of ['base', 'current', 'incoming']) {
    const source = editor.getByRole('region', { name: `${side} version`, exact: true });
    await expect(source.locator('.hljs-keyword').first()).toBeVisible();
    await expect(source.locator('.line-number').first()).toHaveText('1');
  }
  const result = editor.getByRole('textbox', { name: /Resolved contents/ });
  await expect(editor.getByRole('button', { name: 'Save and mark resolved' })).toBeDisabled();
  await result.fill(
    '// The resolved departure board\nexport const FlightBoard = () => <section>Resolved departures</section>;\n',
  );
  await expect(editor.locator('.code-editor-highlight .hljs-keyword').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/productivity-merge.png' });
  await editor.getByRole('button', { name: 'Save and mark resolved' }).click();
  await expect(editor).toBeHidden();
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Activity log' }).click();
  const resolved = page
    .getByRole('dialog', { name: 'Activity log' })
    .getByRole('listitem')
    .filter({ hasText: 'conflict resolve' });
  await expect(resolved.locator('.activity-state')).toHaveText('Success');
  await expect(
    page
      .getByRole('dialog', { name: 'Activity log' })
      .getByRole('listitem')
      .filter({ hasText: 'merge' })
      .locator('.activity-state'),
  ).toHaveText('Failed');
});

for (const theme of ['light', 'dark'] as const) {
  test(`new controls fit a compact window in ${theme} mode`, async ({ page }) => {
    await page.setViewportSize({ width: 1060, height: 800 });
    await page.emulateMedia({ colorScheme: theme });
    await openSample(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.locator('.repo-picker summary').click();
    await expect(page.locator('.repo-picker .menu-group-label')).toHaveText(['Recent', 'kitten']);
    const repositoryRow = page.locator('.repo-picker .recent-menu-item.current');
    const groupBox = await page.locator('.repo-picker .repository-group').first().boundingBox();
    const rowBox = await repositoryRow.boundingBox();
    expect(rowBox!.width).toBeCloseTo(groupBox!.width, 0);
    // Up to the pin at the end, the whole row opens the repository.
    await repositoryRow.hover({ position: { x: rowBox!.width - 40, y: rowBox!.height / 2 } });
    await page.screenshot({ path: `test-results/repository-menu-${theme}.png` });
    await repositoryRow.click({ position: { x: rowBox!.width - 40, y: rowBox!.height / 2 } });
    await expect(page.locator('.repo-picker')).not.toHaveAttribute('open');
    await page.locator('.repo-picker summary').click();
    await page.getByRole('button', { name: 'Workspaces…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Repository workspaces' });
    await dialog.getByRole('textbox', { name: 'New workspace name' }).fill('Airport');
    await dialog.getByRole('button', { name: 'Create workspace' }).click();
    const fetch = dialog.getByRole('button', { name: 'Fetch workspace' });
    const bounds = await dialog.boundingBox();
    for (const button of await dialog.getByRole('button').all()) {
      const box = await button.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(bounds!.x);
      expect(box!.x + box!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
    }
    await expect(fetch).toBeEnabled();
    expect(await fetch.evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe(
      'rgba(0, 0, 0, 0)',
    );
    await page.screenshot({ path: `test-results/productivity-workspace-${theme}.png` });
    await dialog.getByRole('button', { name: 'Close dialog' }).click();
    await page.getByRole('tab', { name: 'Repository', exact: true }).click();
    await page.getByRole('button', { name: 'Worktrees & submodules' }).click();
    const linked = page.getByRole('dialog', { name: 'Worktrees and submodules' });
    await linked
      .getByRole('textbox', { name: 'Submodule URL' })
      .fill('https://github.com/kitten/runway-tools.git');
    await linked.getByRole('textbox', { name: 'Submodule folder' }).fill('vendor/tools');
    await linked
      .getByRole('button', { name: 'Add submodule', exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/productivity-submodule-${theme}.png` });
    await linked.getByRole('textbox', { name: 'File pattern' }).fill('*.psd');
    await linked
      .getByRole('button', { name: 'Track pattern', exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/productivity-lfs-${theme}.png` });
    await linked.getByRole('button', { name: 'Close dialog' }).click();
    await page.getByRole('tab', { name: /^Changes/ }).click();
    await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
    const heading = page.locator('.diff-heading');
    const controls = await heading.getByRole('button', { name: 'Diff context' }).boundingBox();
    const headingBox = await heading.boundingBox();
    expect(controls!.x + controls!.width).toBeLessThan(headingBox!.x + headingBox!.width);
    await page.screenshot({ path: `test-results/productivity-diff-${theme}.png` });
  });
}
