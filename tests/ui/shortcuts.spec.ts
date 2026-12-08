import { expect, test, type Page } from '@playwright/test';

async function desktop(page: Page) {
  await page.addInitScript(() => sessionStorage.setItem('fixtureSignedIn', 'true'));
  await page.route('https://avatars.githubusercontent.com/**', (route) => route.abort());
  await page.route(/^http:\/\/127\.0\.0\.1:\d+\/$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace('/src/main.tsx', '/tests/ui/desktop-entry.ts'),
    });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  // Restored history can render before the launch gate releases keyboard input.
  await expect(page.locator('.app-shell')).not.toHaveAttribute('inert');
}

const mutations = (page: Page) => page.evaluate(() => (window as any).__gitkittenTest.mutations);

test('shortcut list works from signed-out home and blocks repository shortcuts', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Keyboard shortcuts', exact: true }).click();
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(help).toContainText('Switch branch');
  await expect(help).toContainText('Shift+P');
  await expect(help.getByRole('region')).toHaveCount(5);
  const pull = help.locator('.keyboard-shortcuts > div').filter({ hasText: /^Pull/ });
  await expect(pull.locator('kbd')).toHaveText(['Ctrl', 'Shift', 'P']);
  await expect(help.locator('dt')).toHaveCount(23);
  const nextFile = help.locator('.keyboard-shortcuts > div').filter({ hasText: 'Next file' });
  await expect(nextFile.locator('kbd')).toHaveText(['Alt', 'Shift', '↓']);
  await page.keyboard.press('Control+Shift+n');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/keyboard-shortcuts.png' });
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
  await page.keyboard.press('Control+/');
  await expect(help).toBeVisible();
  // Desktop webviews must also dismiss without the browser's native cancel event.
  await help.getByRole('button', { name: 'Close dialog' }).dispatchEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  await expect(help).toBeHidden();
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Control+p');
  await page.keyboard.press('Control+Shift+p');
  await expect(page.getByRole('heading', { name: 'Commit history' })).toHaveCount(0);
});

test('branch shortcuts focus the picker and preserve changes confirmation', async ({ page }) => {
  await desktop(page);
  await expect(page.getByRole('button', { name: 'Keyboard shortcuts', exact: true })).toHaveCount(
    0,
  );
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByRole('menuitem')).toHaveText([
    'Activity log',
    'Open terminal',
    'Keyboard shortcuts',
    'Settings',
    'Sign out',
  ]);
  await page.screenshot({ path: 'test-results/keyboard-account-menu.png' });
  await page.getByRole('menuitem', { name: 'Keyboard shortcuts' }).click();
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+b');
  await expect(page.getByRole('textbox', { name: 'Filter branches' })).toBeFocused();
  await page.getByRole('textbox', { name: 'Filter branches' }).fill('flight-board');
  await page.getByRole('option', { name: /feature\/flight-board/ }).click();
  const switching = page.getByRole('dialog', { name: 'Switch branch', exact: true });
  await expect(switching).toBeVisible();
  expect(await mutations(page)).toEqual([]);
  await page.keyboard.press('Control+p');
  await page.keyboard.press('Control+Shift+n');
  expect(await mutations(page)).toEqual([]);
  await switching.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.keyboard.press('Control+Shift+n');
  const creating = page.getByRole('dialog', { name: 'Create branch' });
  await expect(creating.getByRole('textbox')).toBeFocused();
  await creating.getByRole('textbox').fill('feature/shortcuts');
  await page.keyboard.press('Control+Enter');
  await expect(switching).toBeVisible();
  expect(await mutations(page)).toEqual([]);
});

test('sync shortcuts reuse push and pull and respect operation and upstream guards', async ({
  page,
}) => {
  await desktop(page);
  await page.keyboard.press('Control+p');
  await expect
    .poll(async () => (await mutations(page)).filter((m: any) => m.action === 'push'))
    .toEqual([{ action: 'push', value: 'origin' }]);
  await expect(page.locator('.status-bar')).not.toContainText('Pushing');
  await page.keyboard.press('Control+Shift+p');
  await expect
    .poll(async () => (await mutations(page)).filter((m: any) => m.action === 'pull'))
    .toEqual([{ action: 'pull' }]);
  await expect(page.locator('.status-bar')).not.toContainText('Pulling');
  await page.evaluate(() => {
    (window as any).__gitkittenTest.operation = 'merge';
  });
  await page.keyboard.press('Control+r');
  await expect(page.locator('.operation-notice')).toBeVisible();
  const before = await mutations(page);
  for (const key of ['Control+p', 'Control+Shift+p', 'Control+b', 'Control+Shift+n'])
    await page.keyboard.press(key);
  expect(await mutations(page)).toEqual(before);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => {
    (window as any).__gitkittenTest.operation = null;
    (window as any).__gitkittenTest.upstream = null;
  });
  await page.keyboard.press('Control+r');
  await expect(page.locator('.operation-notice')).toHaveCount(0);
  await page.keyboard.press('Control+Shift+p');
  expect(await mutations(page)).toEqual(before);
});

test('sandbox supports branch creation through keyboard shortcuts', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  await page.keyboard.press('Control+Shift+n');
  await page
    .getByRole('dialog', { name: 'Create branch' })
    .getByRole('textbox')
    .fill('feature/keyboard');
  await page.keyboard.press('Control+Enter');
  const switching = page.getByRole('dialog', { name: 'Switch branch', exact: true });
  await switching.getByRole('button', { name: 'Switch branch', exact: true }).click();
  await expect(switching).toBeHidden();
  await expect(page.locator('.branch-picker > summary')).toContainText('feature/keyboard');
});

test('the macOS menu bar runs actions, follows availability and owns its keys', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }),
  );
  await desktop(page);
  const available = () => page.evaluate(() => (window as any).__gitkittenTest.menuActions);
  const choose = (id: string) =>
    page.evaluate((id) => (window as any).__gitkittenTest.chooseMenuItem(id), id);
  await expect.poll(available).toEqual(expect.arrayContaining(['clone', 'push', 'switch_branch']));
  // Not diverged, so there is nothing to force push.
  expect(await available()).not.toContain('force_push');

  // The menu receives ⌘ keys; handling them here too would run the action twice.
  await page.keyboard.press('Meta+Shift+n');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await choose('new_branch');
  await expect(page.getByRole('dialog', { name: 'Create branch' })).toBeVisible();
  await choose('clone');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await choose('clone');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await choose('branches');
  await expect(page.getByRole('tab', { name: 'Repository' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await choose('switch_branch');
  await expect(page.getByRole('textbox', { name: 'Filter branches' }).first()).toBeFocused();
  await page.keyboard.press('Escape');
  await choose('push');
  await expect.poll(async () => (await mutations(page)).at(-1)?.action).toBe('push');
});
