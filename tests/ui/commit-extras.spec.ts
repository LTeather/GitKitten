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

test('right-clicking the author opens them on GitHub or copies their details', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => void ((window as any).copied = text) },
    });
  });
  await openWorkspace(page);
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  const author = page.getByRole('group', { name: /^Author / });
  const menu = page.getByRole('menu', { name: /^Actions for / });
  const choose = async (name: string) => {
    await author.click({ button: 'right' });
    await menu.getByRole('menuitem', { name }).click();
  };
  await expect(author.locator('.avatar')).toBeVisible();
  // As bright as the commit's title, unlike names in the history.
  const color = (node: Element) => getComputedStyle(node).color;
  expect(await author.locator('strong').evaluate(color)).not.toBe(
    await page.locator('.commit-row .commit-author').first().evaluate(color),
  );
  await author.click({ button: 'right' });
  await expect(menu.getByRole('menuitem', { name: 'Copy GitHub username' })).toBeVisible();
  await page.waitForTimeout(200);
  await page.screenshot({ path: 'test-results/author-menu.png' });
  await page.keyboard.press('Escape');
  await choose('View profile on GitHub');
  await choose('View their commits on GitHub');
  expect(await page.evaluate(() => (window as any).__gitkittenTest.openedUrls.slice(-2))).toEqual([
    'https://github.com/kitten-developer',
    'https://github.com/kitten/cat/commits?author=kitten-developer',
  ]);
  await choose('Copy email');
  expect(await page.evaluate(() => (window as any).copied)).toBe('developer@example.com');
});

test('an author without a known account can still be copied', async ({ page }) => {
  await openWorkspace(page, { mode: 'unpublished-commit' });
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  await page.getByRole('group', { name: /^Author / }).click({ button: 'right' });
  const item = (name: string) => page.getByRole('menuitem', { name });
  await expect(item('View profile on GitHub')).toBeDisabled();
  await expect(item('Copy name')).toBeEnabled();
});
