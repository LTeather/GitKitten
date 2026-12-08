import { expect, test, type Page } from '@playwright/test';

async function desktop(page: Page) {
  await page.route('https://avatars.githubusercontent.com/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#624b99"/><circle cx="32" cy="24" r="11" fill="#d8c9ff"/><path d="M10 64c0-29 44-29 44 0" fill="#d8c9ff"/></svg>',
    }),
  );
  await page.route(/^http:\/\/127\.0\.0\.1:\d+\/$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace('/src/main.tsx', '/tests/ui/desktop-entry.ts'),
    });
  });
  await page.goto('/');
}

async function signIn(page: Page) {
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await expect(page.getByRole('button', { name: /Open a repository/ })).toBeEnabled();
}

async function expectRepositoryActionsLocked(page: Page) {
  for (const name of ['Open a repository', 'Clone repository', 'New repository']) {
    await expect(page.getByRole('button', { name: new RegExp(name) })).toBeDisabled();
  }
}

test('signed-out home is compact and blocks repository actions and shortcuts', async ({ page }) => {
  await desktop(page);
  await expect(page.getByRole('heading', { name: 'Welcome to GitKitten' })).toBeVisible();
  await expectRepositoryActionsLocked(page);
  await expect(page.getByRole('button', { name: /cat \/projects\/cat/ })).toHaveCount(0);
  await expect(page.getByText('A LITTLE CLARITY FOR YOUR CODE')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/gitkitten-home-signed-out.png' });
  await page.keyboard.press('Control+o');
  await expect(
    page.getByRole('region', { name: 'Notifications' }).getByRole('status'),
  ).toContainText('Sign in with GitHub before');
  const commands = await page.evaluate(() => (window as any).__gitkittenTest.commands);
  expect(commands).not.toContain('repository');
  expect(commands).not.toContain('plugin:dialog|open');
});

test('home sign-in opens browser, unlocks actions and exposes recent repositories', async ({
  page,
}) => {
  await desktop(page);
  await signIn(page);
  await expect(page.getByText('Connected as kitten-developer')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
  const urls = await page.evaluate(() => (window as any).__gitkittenTest.openedUrls);
  expect(urls).toContain('https://github.com/login/device');
  await expect(page.getByRole('button', { name: /Clone repository/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: /New repository/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: /cat \/projects\/cat/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/gitkitten-home-signed-in.png' });
});

test('settings and home share sign-in state, and sign-out closes the workspace', async ({
  page,
}) => {
  await desktop(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(page.getByText('OAuth client ID')).toHaveCount(0);
  await settings.getByRole('button', { name: 'Sign in with GitHub' }).click();
  // Finishing sign-in closes Settings; the account menu shows who is signed in.
  await expect(settings).toBeHidden();
  await expect(page.getByRole('button', { name: 'Account menu', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /cat \/projects\/cat/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  // Signed in, the GitHub section starts folded; signing out asks first.
  await settings.locator('summary', { hasText: 'GitHub account' }).click();
  await settings.getByRole('button', { name: 'Sign out', exact: true }).click();
  const confirm = settings.getByRole('group', { name: 'Confirm sign out' });
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(settings.getByText('Connected as kitten-developer')).toBeVisible();
  await settings.getByRole('button', { name: 'Sign out', exact: true }).click();
  await confirm.getByRole('button', { name: 'Sign out', exact: true }).click();
  // Confirming sign-out closes Settings too.
  await expect(settings).toBeHidden();
  await expectRepositoryActionsLocked(page);
  await expect(page.getByRole('heading', { name: 'Commit history' })).toHaveCount(0);
});

test('GitHub avatar opens an accessible account menu with settings and sign-out', async ({
  page,
}) => {
  await desktop(page);
  await signIn(page);
  const trigger = page.getByRole('button', { name: 'Account menu', exact: true });
  await expect(
    trigger.getByRole('img', { name: "kitten-developer's GitHub profile" }),
  ).toBeVisible();
  await trigger.press('ArrowDown');
  const menu = page.getByRole('menu', { name: 'GitHub account' });
  await expect(menu.getByText('kitten-developer', { exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Activity log', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitem', { name: 'Sign out', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitem', { name: 'Settings', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole('heading', { name: 'Welcome to GitKitten' }).click();
  await expect(menu).toHaveCount(0);
  await trigger.click();
  await page.screenshot({ path: 'test-results/gitkitten-account-menu.png' });
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Sign out of GitHub?' });
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(trigger).toBeVisible();
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
  await confirm.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expectRepositoryActionsLocked(page);
  await expect(trigger).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
});

test('profile image failures fall back to an account initial', async ({ page }) => {
  await desktop(page);
  await page.route('https://avatars.githubusercontent.com/**', (route) => route.abort());
  await signIn(page);
  const trigger = page.getByRole('button', { name: 'Account menu', exact: true });
  await expect(trigger.locator('.profile-avatar')).toHaveText('K');
  await trigger.click();
  await expect(page.getByRole('menuitem', { name: 'Settings', exact: true })).toBeVisible();
});

test('cancelling device login keeps repository actions locked', async ({ page }) => {
  await desktop(page);
  await page.evaluate(() => {
    (window as any).__gitkittenTest.mode = 'pending';
  });
  await page.getByRole('button', { name: 'Sign in with GitHub' }).click();
  await expect(page.getByText('CATS-1234')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel sign-in' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__gitkittenTest.pending)).toBe(false);
  await expectRepositoryActionsLocked(page);
  await expect(page.getByRole('button', { name: 'Sign in with GitHub' })).toBeEnabled();
});

test('the sign-in code can be copied to the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await desktop(page);
  await page.evaluate(() => {
    (window as any).__gitkittenTest.mode = 'pending';
  });
  await page.getByRole('button', { name: 'Sign in with GitHub' }).click();
  await page.getByRole('button', { name: 'Copy code' }).click();
  await expect(page.getByRole('button', { name: 'Code copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('CATS-1234');
  await page.locator('.device-code').screenshot({ path: 'test-results/device-code.png' });
  // The tick goes back to a copy icon after a moment.
  await expect(page.getByRole('button', { name: 'Copy code' })).toBeVisible({ timeout: 4000 });
});

test('saved sessions restore access while expired sessions stay locked', async ({ page }) => {
  await desktop(page);
  await signIn(page);
  await page.reload();
  // A saved session reopens the last repository.
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem('fixtureMode', 'expired-session'));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in with GitHub' })).toBeVisible();
  await expectRepositoryActionsLocked(page);
});

test('browsing GitHub lists private repositories and shows rate limits', async ({ page }) => {
  await desktop(page);
  await signIn(page);
  await page.getByRole('button', { name: 'Browse GitHub' }).click();
  const dialog = page.getByRole('dialog', { name: 'Clone a repository' });
  await expect(
    dialog.getByRole('button', { name: 'kitten/private-1-0', exact: true }),
  ).toBeVisible();
  // Later pages load by themselves.
  await dialog.getByRole('textbox', { name: 'Filter your repositories' }).fill('private-2-0');
  await expect(
    dialog.getByRole('button', { name: 'kitten/private-2-0', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    (window as any).__gitkittenTest.mode = 'rate-limit';
  });
  await page.getByRole('button', { name: 'Browse GitHub' }).click();
  await expect(dialog.getByText(/API rate limit exceeded/)).toBeVisible();
});

test('credential prompt remains usable while a Git operation is busy', async ({ page }) => {
  await desktop(page);
  await signIn(page);
  await page.getByRole('button', { name: /cat \/projects\/cat/ }).click();
  await page.evaluate(() => {
    (window as any).__gitkittenTest.mode = 'credential';
  });
  await page.getByLabel('Sync options').click();
  await page.getByRole('button', { name: 'Fetch origin', exact: true }).click();
  const prompt = page.getByRole('dialog', { name: 'Git needs a credential' });
  await expect(prompt).toBeVisible();
  await prompt.getByLabel('Password for Git:').fill('test-fixture-only');
  await prompt.getByRole('button', { name: 'Submit credential' }).click();
  await expect(prompt).not.toBeVisible();
  await expect(page.getByRole('button', { name: /Push origin/ })).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__gitkittenTest.credentialAnswered)).toBe(true);
});

test('repository without a first commit still opens working changes', async ({ page }) => {
  await desktop(page);
  await signIn(page);
  await page.evaluate(() => {
    (window as any).__gitkittenTest.mode = 'unborn-head';
  });
  await page.getByRole('button', { name: /cat \/projects\/cat/ }).click();
  await expect(page.getByRole('heading', { name: 'A fresh start' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /^Changes/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByLabel('Commit summary')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

for (const colorScheme of ['dark', 'light'] as const) {
  test(`pending sign-in actions remain prominent in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await desktop(page);
    await page.evaluate(() => {
      (window as any).__gitkittenTest.mode = 'pending';
    });
    for (const settings of [false, true]) {
      if (settings) await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const container = settings ? page.getByRole('dialog') : page.locator('.welcome-card');
      await container.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
      const open = container.getByRole('button', { name: 'Open authorization page' });
      const cancel = container.getByRole('button', { name: 'Cancel sign-in' });
      await expect(open).toHaveClass('primary');
      await expect(open).toHaveCSS('background-color', 'rgb(173, 152, 255)');
      await expect(cancel).toHaveCSS('border-top-width', '1px');
      await page.screenshot({
        path: `test-results/sign-in-${colorScheme}-${settings ? 'settings' : 'home'}.png`,
      });
      await cancel.click();
      await expect(open).toHaveCount(0);
    }
  });
}

test('settings save only the Git executable and show the app version', async ({ page }) => {
  await desktop(page);
  await signIn(page);
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog.getByText(/^GitKitten version \d+\.\d+\.\d+$/)).toBeVisible();
  // GitHub account comes first; both it and Git executable start folded.
  const github = dialog.locator('summary', { hasText: 'GitHub account' });
  const gitSection = dialog.locator('summary', { hasText: 'Git executable' });
  expect((await github.boundingBox())!.y).toBeLessThan((await gitSection.boundingBox())!.y);
  await expect(dialog.getByRole('button', { name: 'Sign out' })).toBeHidden();
  await expect(dialog.getByRole('textbox', { name: 'Git executable' })).toBeHidden();
  await github.click();
  await expect(dialog.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await gitSection.click();
  // Saving sits with the one field that needs it, and waits for a change.
  const save = dialog.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Git executable' }).fill('C:/Git/bin/git.exe');
  await expect(save).toBeEnabled();
  const git = (await dialog.getByRole('textbox', { name: 'Git executable' }).boundingBox())!;
  const saveBox = (await save.boundingBox())!;
  expect(saveBox.y).toBeGreaterThan(git.y);
  expect(saveBox.y).toBeLessThan(
    (await dialog.getByRole('heading', { name: 'App updates' }).boundingBox())!.y,
  );
  await dialog.screenshot({ path: 'test-results/settings.png' });
  await save.click();
  await expect(dialog.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
});
