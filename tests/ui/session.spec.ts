import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

async function relaunchSignedIn(page: Page) {
  await page.evaluate(() => sessionStorage.setItem('fixtureSignedIn', 'true'));
  await page.goto('/');
}

test('relaunching reopens the last repository with its branch filter and selected commit', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'feature/flight-board', exact: true }).click();
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit details' })).toBeVisible();

  await expect(page.getByRole('heading', { name: 'feature/flight-board' })).toBeVisible();

  await relaunchSignedIn(page);
  await expect(page.getByRole('heading', { name: 'feature/flight-board' })).toBeVisible();
  await expect(page.locator('.commit-inspector')).toContainText('Add live departure status');
});

test('relaunching restores the open pull request', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  await page.getByRole('button', { name: 'A better flight board' }).click();
  await expect(page.locator('.github-card.expanded')).toContainText('A better flight board');

  await relaunchSignedIn(page);
  await expect(page.locator('.github-card.expanded')).toContainText('A better flight board');
});

test('signing in during a run keeps the welcome screen', async ({ page }) => {
  await openWorkspace(page);
  await page.evaluate(() => sessionStorage.removeItem('fixtureSignedIn'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await expect(page.getByRole('button', { name: /Open a repository/ })).toBeEnabled();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toHaveCount(0);
});

for (const offline of ['true', 'hang'])
  test(`starting without GitHub reopens the last repository (${offline})`, async ({ page }) => {
    await openWorkspace(page);
    await page.evaluate((value) => sessionStorage.setItem('fixtureOffline', value), offline);
    await relaunchSignedIn(page);
    await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible({
      timeout: 10_000,
    });
  });

test('a session found expired after starting offline asks to sign in', async ({ page }) => {
  await openWorkspace(page);
  await page.evaluate(() => sessionStorage.setItem('fixtureOffline', 'true'));
  await relaunchSignedIn(page);
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();

  await page.evaluate(() => {
    Object.assign((window as any).__gitkittenTest, { mode: 'expired-session' });
    window.dispatchEvent(new Event('online'));
  });
  await expect(
    page.getByRole('button', { name: 'Sign in with GitHub', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('GitHub session expired.');
  expect(await page.evaluate(() => localStorage.getItem('gitkitten.account'))).toBeNull();
});

test('without a remembered account, reconnecting unlocks the app', async ({ page }) => {
  await openWorkspace(page);
  await page.evaluate(() => {
    sessionStorage.setItem('fixtureOffline', 'true');
    localStorage.removeItem('gitkitten.account');
  });
  await relaunchSignedIn(page);
  await expect(
    page.getByRole('button', { name: 'Sign in with GitHub', exact: true }),
  ).toBeVisible();
  await page.evaluate(() => {
    Object.assign((window as any).__gitkittenTest, { offline: null });
    window.dispatchEvent(new Event('online'));
  });
  await expect(page.getByRole('button', { name: /Open a repository/ })).toBeEnabled();
});
