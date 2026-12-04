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
  await page.getByRole('tab', { name: 'Branches', exact: true }).click();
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
  await page.getByRole('tab', { name: 'Branches', exact: true }).click();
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
