import { expect, test, type Page } from '@playwright/test';
import { chooseChoice } from './choice';
import { openWorkspace } from './workspace';

// The Git identity, starting workflows by hand, and opening folders and links
// from outside the app.

const state = (page: Page, key: string) =>
  page.evaluate((key) => (window as any).__gitkittenTest[key], key);

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
}
/** What a second start of the app, or a clicked link, does. */
const ask = (page: Page, request: unknown) =>
  page.evaluate(async (request) => {
    (window as any).__gitkittenTest.openRequest = request;
    await (window as any).__TAURI_INTERNALS__.invoke('plugin:event|emit', {
      event: 'open-request',
    });
  }, request);
const link = (change = {}) => ({
  kind: 'repository',
  owner: 'Kitten',
  repo: 'cat',
  url: 'https://github.com/Kitten/cat.git',
  branch: null,
  pull: null,
  ...change,
});

test('asks for a missing Git name and email', async ({ page }) => {
  await openWorkspace(page, { identity: { name: '', email: '' } });
  await openSettings(page);
  const section = page.locator('.settings-collapsible', { hasText: 'Git identity' });
  // Commits fail without them, so the section is already open.
  await expect(section.getByRole('textbox', { name: 'Your name' })).toBeVisible();
  await expect(section.getByRole('button', { name: 'Save' })).toBeDisabled();
  await section.getByRole('button', { name: 'Use GitHub details' }).click();
  await expect(section.getByRole('textbox', { name: 'Your email' })).toHaveValue(
    '42+kitten-developer@users.noreply.github.com',
  );
  await section.getByRole('textbox', { name: 'Your name' }).fill(' Ada Kitten ');
  await page.screenshot({ path: 'test-results/git-identity.png' });
  await section.getByRole('button', { name: 'Save' }).click();
  await expect(section.getByRole('status')).toHaveText('Saved.');
  expect(await state(page, 'identity')).toEqual({
    name: 'Ada Kitten',
    email: '42+kitten-developer@users.noreply.github.com',
  });
});

test('takes over GitHub Desktop links only when asked', async ({ page }) => {
  await openWorkspace(page);
  await openSettings(page);
  // A known identity stays folded.
  await expect(page.getByRole('textbox', { name: 'Your name' })).toBeHidden();
  await page.getByText('GitHub account', { exact: true }).click();
  const toggle = page.getByRole('switch', { name: 'Open GitHub Desktop links' });
  await expect(toggle).not.toBeChecked();
  await page.screenshot({ path: 'test-results/github-links.png' });
  await toggle.click();
  await expect(toggle).toBeChecked();
  expect(await state(page, 'links')).toEqual({ supported: true, enabled: true });
});

test('starts a workflow with its inputs', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  await page.locator('.github-panel').getByRole('button', { name: 'Actions', exact: true }).click();
  await page.getByRole('button', { name: 'Run workflow' }).click();
  const form = page.getByRole('form', { name: 'Run workflow' });
  // Only the workflow with a workflow_dispatch trigger is offered.
  await expect(form.getByRole('button', { name: /^Workflow:/ })).toContainText('deploy');
  const run = form.getByRole('button', { name: 'Run workflow' });
  await expect(run).toBeDisabled();
  await form.getByRole('textbox', { name: /Gate to open/ }).fill('B7');
  await chooseChoice(form.getByRole('button', { name: /^level/ }), 'low');
  await form.getByRole('checkbox', { name: 'Dry run' }).uncheck();
  await page.screenshot({ path: 'test-results/run-workflow.png' });
  await run.click();
  await expect(form).toBeHidden();
  await expect(page.getByText('Started deploy.')).toBeVisible();
  expect(await state(page, 'runWrites')).toEqual([
    {
      action: 'dispatch',
      workflow: 2,
      branch: 'main',
      inputs: { gate: 'B7', level: 'low', dry: 'false' },
    },
  ]);
});

test('opens a linked pull request in the local clone', async ({ page }) => {
  await openWorkspace(page);
  await ask(page, link({ branch: 'feature/board', pull: 7 }));
  await expect(page.getByLabel('Pull request #7')).toBeVisible();
  expect(await state(page, 'mutations')).toEqual([]);
});

test('asks before switching to a linked branch', async ({ page }) => {
  await openWorkspace(page);
  const branch = await page.evaluate(async () => {
    const snapshot = await (window as any).__TAURI_INTERNALS__.invoke('repository', {
      path: '/projects/cat',
    });
    return snapshot.references
      .map((ref: { name: string }) => ref.name)
      .find((name: string) => name.startsWith('refs/heads/') && !name.endsWith('/main'))
      .slice('refs/heads/'.length);
  });
  await ask(page, link({ branch }));
  const dialog = page.getByRole('dialog', { name: `Switch to ${branch}?` });
  await expect(dialog).toBeVisible();
  expect(await state(page, 'mutations')).toEqual([]);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await ask(page, link({ branch: 'nowhere' }));
  await expect(page.getByText('Fetch to get the branch nowhere')).toBeVisible();
});

test('offers to clone a linked repository that is not here, and reports bad links', async ({
  page,
}) => {
  await openWorkspace(page);
  await ask(page, link({ repo: 'dog', url: 'https://github.com/Kitten/dog.git' }));
  const dialog = page.getByRole('dialog', { name: 'Clone a repository' });
  await expect(dialog.getByRole('textbox', { name: 'Repository URL' })).toHaveValue(
    'https://github.com/Kitten/dog.git',
  );
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await ask(page, { kind: 'invalid', message: 'This link cannot be opened.' });
  await expect(page.getByText('This link cannot be opened.').first()).toBeVisible();
});

test('a folder asked for while signed out opens after signing in', async ({ page }) => {
  await page.route('https://avatars.githubusercontent.com/**', (route) => route.abort());
  await page.route(/^http:\/\/127\.0\.0\.1:\d+\/$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace('/src/main.tsx', '/tests/ui/desktop-entry.ts'),
    });
  });
  await page.addInitScript(() =>
    sessionStorage.setItem(
      'fixtureOpenRequest',
      JSON.stringify({ kind: 'folder', path: '/projects/cat' }),
    ),
  );
  await page.goto('/');
  await expect(page.getByText('Sign in with GitHub before opening').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeHidden();
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
});

test('switching repository says which one is opening until it is on screen', async ({ page }) => {
  await openWorkspace(page);
  const hold = () =>
    page.evaluate(() => {
      const state = (window as any).__gitkittenTest;
      state.refreshHold = new Promise((resolve) => (state.releaseRefresh = resolve));
    });
  const release = () =>
    page.evaluate(() => {
      const state = (window as any).__gitkittenTest;
      state.refreshHold = null;
      state.releaseRefresh();
    });
  const cover = page.locator('.opening-cover');
  const picker = page.locator('.repo-picker summary');

  await hold();
  await ask(page, { kind: 'folder', path: '/projects/kennel' });
  await expect(cover).toHaveText('Opening kennel…');
  await expect(picker).toContainText('Opening repository');
  await expect(picker).toContainText('kennel');
  // The previous repository cannot be changed by mistake meanwhile.
  await expect(page.locator('.opening-content').first()).toHaveAttribute('inert', '');
  await expect(page.locator('.sync-primary')).toBeDisabled();
  await expect(cover).toHaveCSS('opacity', '1');
  await page.screenshot({ path: 'test-results/opening-repository.png' });
  await release();
  await expect(cover).toHaveCount(0);
  await expect(picker).toContainText('Current repository');
  await expect(picker).toContainText('kennel');

  // One that cannot be opened leaves the current one usable.
  await page.evaluate(() => ((window as any).__gitkittenTest.missing = ['/projects/gone']));
  await hold();
  await ask(page, { kind: 'folder', path: '/projects/gone' });
  await expect(cover).toHaveText('Opening gone…');
  await release();
  await expect(cover).toHaveCount(0);
  await expect(picker).toContainText('kennel');
  await expect(page.locator('.sync-primary')).toBeEnabled();
});
