import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('commit nodes show GitHub avatars where known and fall back to initials', async ({ page }) => {
  await openWorkspace(page, { avatars: true });
  const graph = page.getByLabel('Commit history', { exact: true });
  await expect(graph.locator('.graph-avatar').first()).toHaveAttribute(
    'href',
    'https://avatars.githubusercontent.com/u/123?v=4',
  );
  // Merge commits are drawn as plain dots, so not every row has an avatar.
  expect(await graph.locator('.graph-avatar').count()).toBeGreaterThan(3);
  await page.screenshot({ path: 'test-results/history-graph.png' });
});

test('avatars that fail to load show the author initials', async ({ page }) => {
  await openWorkspace(page);
  const graph = page.getByLabel('Commit history', { exact: true });
  await expect(graph.locator('.graph-node text').first()).toHaveText(/^(JP|AM)$/);
  await expect(graph.locator('.graph-avatar')).toHaveCount(0);
});

test('history columns can be dragged wider or narrower and reset', async ({ page }) => {
  await openWorkspace(page);
  const refCell = page.locator('.commit-row .ref-cell').first();
  const before = (await refCell.boundingBox())!.width;
  const handle = page.getByRole('separator', { name: 'Resize branch and tag column' });
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  expect((await refCell.boundingBox())!.width).toBeCloseTo(before + 80, -1);

  // The author column sits right of the message, so dragging left widens it.
  const author = page.locator('.commit-row .commit-author').first();
  const authorBefore = (await author.boundingBox())!.width;
  await page.getByRole('separator', { name: 'Resize author column' }).focus();
  await page.keyboard.press('ArrowLeft');
  expect((await author.boundingBox())!.width).toBeCloseTo(authorBefore + 10, 0);

  // Widths are remembered, and double-clicking a handle resets that column.
  const saved = await page.evaluate(() => localStorage.getItem('gitkitten.historyColumns'));
  expect(JSON.parse(saved!).refs).toBeCloseTo(172 + 80, -1);
  await page.getByRole('separator', { name: 'Resize branch and tag column' }).dblclick();
  expect((await refCell.boundingBox())!.width).toBeCloseTo(before, 0);
});

test('changed files are listed in path order, like GitHub Desktop', async ({ page }) => {
  await openWorkspace(page);
  const names = await page.locator('.change-file-name').allInnerTexts();
  const paths = names.map((name) => name.trim());
  expect(paths.length).toBeGreaterThan(2);
  expect(paths).toEqual([...paths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
});

test('unpushed commits are marked, and hovering a node names its author', async ({ page }) => {
  await openWorkspace(page);
  const graph = page.getByLabel('Commit history', { exact: true });
  // main is two commits ahead of origin: the merge and the commit it brought in.
  await expect(graph.getByRole('img', { name: 'Not pushed yet' })).toHaveCount(2);
  const pushed = page.getByRole('button', { name: /Polish the airport overview/ });
  await expect(pushed.getByRole('img', { name: 'Not pushed yet' })).toHaveCount(0);
  const local = page.getByRole('button', { name: /Add live departure status/ });
  await expect(local.locator('.graph-node circle[stroke-dasharray]')).toHaveCount(1);

  await local.locator('.graph-node').hover();
  await expect(page.getByRole('tooltip')).toHaveText('Jamie Parker');
  await page.screenshot({ path: 'test-results/unpushed-commits.png' });
});
