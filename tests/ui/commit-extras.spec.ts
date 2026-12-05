import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

const mutations = (page: Page) => page.evaluate(() => (window as any).__gitkittenTest.mutations);

test('co-authors become trailers, and invalid entries block the commit', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('textbox', { name: 'Commit summary' }).fill('Pair on the board');
  await page.getByRole('button', { name: 'Add co-authors' }).click();
  const field = page.getByRole('textbox', { name: 'Co-authors' });
  const commit = page.getByRole('button', { name: /^Commit \d+ files? to / });
  await field.fill('ada@example.com');
  await expect(page.getByRole('alert').filter({ hasText: 'Use Name <email>' })).toBeVisible();
  await expect(commit).toBeDisabled();
  await field.fill('Ada Lovelace <ada@example.com>, Grace Hopper <grace@example.com>');
  await expect(commit).toBeEnabled();
  await page.locator('.commit-composer').screenshot({ path: 'test-results/co-authors.png' });
  await commit.click();
  await expect.poll(async () => (await mutations(page)).length).toBe(1);
  const [request] = await mutations(page);
  expect(request.value).toBe(
    'Pair on the board\n\nCo-authored-by: Ada Lovelace <ada@example.com>\nCo-authored-by: Grace Hopper <grace@example.com>',
  );
});

test('commits GitHub verified show a Verified badge', async ({ page }) => {
  await openWorkspace(page, { mode: 'verified-commit' });
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  const badge = page.locator('.commit-inspector .verified-badge');
  await expect(badge).toHaveText('Verified');
  await page.locator('.author-card').screenshot({ path: 'test-results/verified.png' });
});

test('unverified commits show no badge', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  await expect(page.locator('.commit-inspector .author-card img')).toHaveCount(0);
  await expect(page.locator('.commit-inspector .verified-badge')).toHaveCount(0);
});
