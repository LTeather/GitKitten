import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('two-column layout has tabs, a compact header and a clickable stash row', async ({ page }) => {
  await openWorkspace(page);
  await expect(page.locator('.workspace > aside')).toHaveCount(1);
  await expect(page.locator('.working-tree-row')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Discard unstaged changes' })).toHaveCount(0);
  const sidebar = await page.locator('.repository-sidebar').boundingBox();
  const center = await page.locator('.center-panel').boundingBox();
  expect(sidebar!.x).toBeLessThan(center!.x);
  // The Changes tab already names and counts the changes; no second header row.
  await expect(page.locator('.changes-panel > .inspector-title')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/workspace-layout.png' });
  await page.getByRole('tab', { name: /^Changes/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Repository', exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: /^LOCAL BRANCHES/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/branches-layout.png' });
  await page.getByRole('tab', { name: /^Changes/ }).click();
  await page.getByRole('button', { name: /^Stashed changes/ }).click();
  await expect(page.getByRole('dialog', { name: 'Stashed changes' })).toContainText(
    'WIP: a quieter terminal',
  );
  await page.getByRole('button', { name: 'Restore changes', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toContainEqual({
    action: 'stash_pop',
    value: 'stash@{0}',
    expected: 'a'.repeat(40),
  });
});

test('switch dialog allows cancellation and leaving work in a stash', async ({ page }) => {
  await openWorkspace(page);
  const choose = async () => {
    await page.getByLabel('Current branch', { exact: true }).click();
    await page.getByRole('option', { name: 'feature/flight-board', exact: true }).click();
  };
  await choose();
  await expect(page.getByRole('radio', { name: /Leave my changes on main/ })).toBeChecked();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toEqual([]);
  await choose();
  await page.screenshot({ path: 'test-results/switch-branch.png' });
  await page.getByRole('button', { name: 'Switch branch', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toEqual([
    { action: 'checkout', value: 'feature/flight-board', changes: 'stash' },
  ]);
});

test('fetch animates while pending and footer explains counts', async ({ page }) => {
  await openWorkspace(page, { ahead: 0, behind: 0, fetchDelay: 1200 });
  await page.getByRole('button', { name: /Fetch origin/ }).click();
  await expect(page.locator('.sync-primary .spinning')).toBeVisible();
  await expect(page.locator('.sync-primary')).toContainText('Fetching');
  await expect(page.locator('.sync-primary .spinning')).toHaveCount(0);
  await page.locator('.status-bar span[tabindex]').nth(1).hover();
  await expect(page.getByRole('tooltip')).toContainText('commits ahead');
});

test('push shows a spinner and its progress until it finishes', async ({ page }) => {
  await openWorkspace(page, { ahead: 2, behind: 0, syncDelay: 1200 });
  const sync = page.locator('.sync-primary');
  await sync.click();
  await expect(sync.locator('.spinning')).toBeVisible();
  await expect(sync).toContainText('Pushing…');
  await expect(sync).toContainText('Sending commits to origin');
  await expect(sync).toHaveAttribute('aria-busy', 'true');
  await page.screenshot({
    path: 'test-results/push-progress.png',
    clip: { x: 0, y: 0, width: 1100, height: 60 },
  });
  await expect(sync.locator('.spinning')).toHaveCount(0);
  await expect(sync).not.toContainText('Pushing…');
  await expect(sync).toHaveAttribute('aria-busy', 'false');
});

test('file context menu copies, ignores, and confirms discard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openWorkspace(page);
  const row = page.locator('.change-item', { hasText: 'src/components/FlightBoard.tsx' });
  await row.click({ button: 'right' });
  await page.screenshot({ path: 'test-results/changed-file-menu.png' });
  await page.getByRole('menuitem', { name: 'Copy relative file path', exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'src/components/FlightBoard.tsx',
  );
  await row.click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Ignore file (add to .gitignore)', exact: true })
    .click();
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Discard changes…', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Discard all staged and unstaged changes');
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__gitkittenTest.mutations.length))
    .toBe(2);
});

test('settings buttons align and commit authors use GitHub avatars with fallback', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  // Git executable starts folded when Git is found.
  await page.getByRole('dialog').locator('summary', { hasText: 'Git executable' }).click();
  const input = (await page.getByRole('textbox', { name: 'Git executable' }).boundingBox())!;
  const browse = (await page.getByRole('button', { name: 'Browse', exact: true }).boundingBox())!;
  expect(Math.abs(input.y - browse.y)).toBeLessThan(1);
  expect(Math.abs(input.height - browse.height)).toBeLessThan(1);
  await page.screenshot({ path: 'test-results/settings-layout.png' });
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.route('https://avatars.githubusercontent.com/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="16" fill="#ad98ff"/></svg>',
    }),
  );
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  const avatar = page.locator('.author-card img');
  await expect(avatar).toBeVisible();
  await page.screenshot({ path: 'test-results/commit-details.png' });
  await avatar.evaluate((img) => img.dispatchEvent(new Event('error')));
  await expect(avatar).toHaveCount(0);
  await expect(page.locator('.author-card .avatar')).toBeVisible();
});

test('footer branch and sync counts space icons from text and centre them vertically', async ({
  page,
}) => {
  await openWorkspace(page);
  const measurements = await page
    .locator('.status-bar .status-item:not(.status-counts), .status-bar .status-count')
    .evaluateAll((items) =>
      items.map((item) => {
        const icon = item.querySelector('svg')!.getBoundingClientRect();
        const text = [...item.childNodes].find(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        )!;
        const range = document.createRange();
        range.selectNode(text);
        const label = range.getBoundingClientRect();
        return {
          gap: label.left - icon.right,
          offset: Math.abs(label.top + label.height / 2 - icon.top - icon.height / 2),
        };
      }),
    );
  expect(measurements).toHaveLength(3);
  for (const item of measurements) {
    expect(item.gap).toBeGreaterThanOrEqual(6);
    expect(item.offset).toBeLessThanOrEqual(2);
  }
  await page.locator('.status-bar').screenshot({ path: 'test-results/footer-spacing.png' });
});

test('status stays beneath the history footer in the content column and remains visible for diffs', async ({
  page,
}) => {
  await openWorkspace(page, { mode: 'syntax-preview' });
  const footer = page.locator('.status-bar');
  const content = page.locator('.center-panel');
  const historyFooter = page.locator('.panel-footer');
  const verify = async () => {
    await expect(footer).toBeVisible();
    await expect(footer).toHaveCount(1);
    const bar = (await footer.boundingBox())!;
    const column = (await content.boundingBox())!;
    expect(bar.x).toBe(column.x);
    expect(bar.width).toBe(column.width);
    expect(Math.abs(bar.y + bar.height - column.y - column.height)).toBeLessThan(1);
    expect(bar.y + bar.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  };
  await verify();
  const history = (await historyFooter.boundingBox())!;
  expect((await footer.boundingBox())!.y).toBe(history.y + history.height);
  await page.screenshot({ path: 'test-results/content-footer-history.png' });
  await page.getByRole('button', { name: 'src/Settings.tsx', exact: true }).click();
  await expect(historyFooter).toBeHidden();
  await verify();
  await page.setViewportSize({ width: 1060, height: 680 });
  await verify();
  await page.screenshot({ path: 'test-results/content-footer-diff.png' });
  await page.getByRole('button', { name: 'Close diff' }).click();
  await expect(historyFooter).toBeVisible();
  await verify();
});

test('the default branch leads the branch lists and the branch dropdown', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  const rows = page.locator('.branch-row .branch-name');
  // All history, then local branches, then remotes; main leads both groups.
  const names = (await rows.allInnerTexts()).map((name) => name.trim());
  expect(names.slice(0, 2)).toEqual(['All history', 'main']);
  expect(names.indexOf('origin/main')).toBe(names.findIndex((name) => name.startsWith('origin/')));
  await page.screenshot({ path: 'test-results/default-branch-first.png' });

  await page.getByLabel('Current branch', { exact: true }).click();
  const list = page.getByRole('listbox', { name: 'Branches' });
  await expect(list.getByRole('option').first()).toHaveAccessibleName('main');
  // Grouped like GitHub Desktop, with remote-only branches among the others.
  const group = (name: string) => list.getByRole('group', { name });
  await expect(group('Default branch').getByRole('option')).toHaveCount(1);
  await expect(group('Recent branches').getByRole('option')).toHaveCount(1);
  await expect(group('Recent branches').getByRole('option')).toHaveAccessibleName(
    'fix/passenger-routing',
  );
  await expect(group('Other branches').getByRole('option').first()).toHaveAccessibleName(
    'feature/flight-board',
  );
  await expect(list.locator('.branch-age').first()).toHaveText(/ago$|just now/);
  await page.screenshot({
    path: 'test-results/branch-dropdown.png',
    clip: { x: 300, y: 40, width: 520, height: 320 },
  });
});

test('the toolbar shows the logo with its name, then just the cat, then nothing', async ({
  page,
}) => {
  await openWorkspace(page);
  const brand = page.locator('.toolbar-brand');
  const name = brand.locator('.brand > span').first();
  const cat = brand.locator('img');
  await expect(name).toBeVisible();
  expect((await cat.boundingBox())!.height).toBe(39);
  await page.setViewportSize({ width: 1070, height: 920 });
  await expect(name).toBeHidden();
  await expect(cat).toBeVisible();
  // At the narrowest layout, a wider sidebar leaves no room even for the cat.
  await page.setViewportSize({ width: 1000, height: 920 });
  const handle = (await page.getByRole('separator', { name: 'Resize sidebar' }).boundingBox())!;
  await page.mouse.move(handle.x + 2, handle.y + 200);
  await page.mouse.down();
  await page.mouse.move(handle.x + 130, handle.y + 200, { steps: 4 });
  await page.mouse.up();
  await expect(brand).toHaveCount(0);
  // The account menu stays reachable however narrow the window gets.
  await expect(page.getByRole('button', { name: 'Account menu', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 920 });
  await expect(name).toBeVisible();
});

test('the branch button fills the toolbar like its neighbours', async ({ page }) => {
  await openWorkspace(page);
  const branch = (await page.locator('.branch-picker > summary').boundingBox())!;
  const sync = (await page.locator('.sync-primary').boundingBox())!;
  expect([branch.y, branch.height]).toEqual([sync.y, sync.height]);
});
