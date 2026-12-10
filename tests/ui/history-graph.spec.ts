import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';
import { demoCommits, demoSnapshot } from '../../src/demo';
import type { Commit, Reference } from '../../src/types';

const oid = (value: number) => value.toString(16).padStart(40, '0');

function crowdedHistory() {
  const lanes = 24;
  const depth = 20;
  const root = lanes * depth + 1;
  const commits: Commit[] = Array.from({ length: root }, (_, index) => ({
    ...demoCommits[index % demoCommits.length],
    oid: oid(index + 1),
    parents: index === root - 1 ? [] : [oid(index + lanes < root - 1 ? index + lanes + 1 : root)],
    subject:
      index === root - 1
        ? 'Shared airport baseline'
        : `Airport layout ${(index % lanes) + 1}: revision ${depth - Math.floor(index / lanes)}`,
  }));
  const references: Reference[] = Array.from({ length: lanes }, (_, lane) => ({
    name:
      lane === 0
        ? 'refs/heads/main'
        : lane === 1
          ? 'refs/heads/fix/passenger-routing'
          : lane === 2
            ? 'refs/heads/feature/flight-board'
            : lane === lanes - 1
              ? 'refs/remotes/origin/release-candidate'
              : `refs/heads/topic/airport-layout-${String(lane).padStart(2, '0')}`,
    oid: commits[lane].oid,
    current: lane === 0,
  })).reverse(); // Ref order intentionally differs from the graph's lane order.
  references.push({ name: 'refs/remotes/origin/not-loaded', oid: oid(99999), current: false });
  return { historyCommits: commits, historyReferences: references };
}

test('history header retains branches sharing lanes and remote-only branches', async ({ page }) => {
  await openWorkspace(page, {
    historyReferences: [
      ...demoSnapshot.references,
      {
        name: 'refs/remotes/origin/release-only',
        oid: demoCommits[2].oid,
        current: false,
      },
    ],
  });
  const legend = page.getByLabel('History branch names');
  await expect(legend.getByRole('button', { name: 'Jump to main', exact: true })).toBeVisible();
  await legend.getByRole('button', { name: /^More history branches:/ }).click();
  const menu = page.getByRole('menu', { name: 'More history branches', exact: true });
  for (const name of [
    'main',
    'feature/flight-board',
    'fix/passenger-routing',
    'origin/release-only',
  ]) {
    await expect(menu.getByRole('menuitemradio', { name, exact: true })).toBeVisible();
  }
  await page.keyboard.press('Escape');
  // Its row label names the remote too, so it never reads as a local branch.
  await expect(
    page.locator(".ref-label[data-ref='refs/remotes/origin/main'] .ref-name"),
  ).toHaveText('origin/main');
  await expect(page.locator('.ref-more').first()).toHaveAttribute(
    'data-tooltip',
    /origin\/release-only/,
  );
});

test('legacy narrow graph widths keep complete nodes, halos and header controls', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem('gitkitten.historyColumns', JSON.stringify({ graph: 30 })),
  );
  await openWorkspace(page);
  const row = page.locator('.commit-row').first();
  await row.click();
  const art = (await row.locator('.graph-art').boundingBox())!;
  expect(art.width).toBeGreaterThanOrEqual(64);
  const halo = (await row.locator('.graph-selection-halo').boundingBox())!;
  expect(halo.x).toBeGreaterThan(art.x);
  expect(halo.x + halo.width).toBeLessThan(art.x + art.width);
  expect(halo.y).toBeGreaterThan(art.y);
  expect(halo.y + halo.height).toBeLessThan(art.y + art.height);
  const header = page.getByLabel('History branch names');
  const headerBox = (await header.boundingBox())!;
  const control = (await header.getByRole('button').boundingBox())!;
  expect(control.x).toBeGreaterThan(headerBox.x);
  expect(control.x + control.width).toBeLessThan(headerBox.x + headerBox.width);
  await page
    .locator('.history-panel')
    .screenshot({ path: 'test-results/history-minimum-width.png' });
});

test('24 branch lanes keep ordered labels, readable subjects and reachable offscreen tips', async ({
  page,
}) => {
  await openWorkspace(page, crowdedHistory());
  const history = page.locator('.history-panel');
  const legend = page.getByLabel('History branch names');
  await expect(legend.locator('.graph-lane-head')).toHaveCount(3);
  expect(
    (await legend.locator('.graph-lane-head').allTextContents()).map((name) => name.trim()),
  ).toEqual(['main', 'fix/passenger-routing', 'feature/flight-board']);
  for (const dot of await legend.locator('.graph-branch-dot').all()) {
    const dotBox = (await dot.boundingBox())!;
    const box = (await legend.boundingBox())!;
    expect(dotBox.x).toBeGreaterThan(box.x);
    expect(dotBox.x + dotBox.width).toBeLessThan(box.x + box.width);
  }
  await history.screenshot({ path: 'test-results/history-many-branches-wide.png' });
  for (const width of [1440, 1100]) {
    await page.setViewportSize({ width, height: 920 });
    await expect
      .poll(async () => (await history.locator('.commit-summary').first().boundingBox())!.width)
      .toBeGreaterThan(200);
    await legend.getByRole('button', { name: /^More history branches:/ }).click();
    const menu = page.getByRole('menu', { name: 'More history branches', exact: true });
    await expect(menu.getByRole('menuitemradio')).toHaveCount(24);
    expect((await menu.getByRole('menuitemradio').allTextContents()).slice(0, 3)).toEqual([
      'main',
      'fix/passenger-routing',
      'feature/flight-board',
    ]);
    // Branches outside the history on show are left out.
    await expect(
      menu.getByRole('menuitemradio', { name: 'origin/not-loaded', exact: true }),
    ).toHaveCount(0);
    await menu
      .getByRole('menuitemradio', { name: 'origin/release-candidate', exact: true })
      .click();
    const selected = history.locator('.commit-row.selected');
    await expect(selected).toHaveAttribute('data-oid', oid(24));
    const art = (await selected.locator('.graph-art').boundingBox())!;
    const node = (await selected.locator('.graph-node').boundingBox())!;
    expect(node.x).toBeGreaterThan(art.x);
    expect(node.x + node.width).toBeLessThan(art.x + art.width);
    expect(await history.locator('.commit-row').count()).toBeLessThan(100);
    expect(await history.locator('.graph-lane-band').count()).toBeLessThan(400);
    await history.screenshot({ path: `test-results/history-many-branches-${width}.png` });
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await history.screenshot({ path: 'test-results/history-many-branches-light.png' });
});

test('commit nodes show GitHub avatars where known and fall back to initials', async ({ page }) => {
  await openWorkspace(page, { avatars: true });
  const graph = page.getByLabel('Commit history', { exact: true });
  await expect(graph.locator('.graph-avatar').first()).toHaveAttribute(
    'href',
    'https://avatars.githubusercontent.com/u/123?v=4',
  );
  // Merge commits have a distinct merge symbol, so not every row has an avatar.
  expect(await graph.locator('.graph-avatar').count()).toBeGreaterThan(3);
  await page.screenshot({ path: 'test-results/history-graph.png' });
});

test('authors outside the default branch are looked up from their own commits', async ({
  page,
}) => {
  const oid = 'b'.repeat(40);
  await openWorkspace(page, {
    avatars: true,
    avatarsFrom: oid,
    historyCommits: [
      {
        oid,
        parents: [],
        author: 'Branch Author',
        email: 'Branch@example.com',
        date: '2026-12-01T12:00:00Z',
        subject: 'Work on another branch',
      },
    ],
  });
  await expect(page.locator('.commit-row .graph-avatar')).toHaveAttribute(
    'href',
    'https://avatars.githubusercontent.com/u/456?v=4',
  );
  await page.screenshot({ path: 'test-results/history-branch-author.png' });
});

test('authors without a linked commit account use the cached GitHub profile avatar', async ({
  page,
}) => {
  await page.addInitScript(() => {
    document.addEventListener(
      'load',
      (event) => {
        if (event.target instanceof SVGImageElement)
          event.target.setAttribute('data-loaded', 'true');
      },
      true,
    );
  });
  await openWorkspace(page, {
    avatars: true,
    avatarsFrom: 'a'.repeat(40),
    profileAvatar: 'https://avatars.githubusercontent.com/u/789?v=4',
    historyCommits: [
      {
        oid: 'b'.repeat(40),
        parents: [],
        author: 'Profile Author',
        email: 'profile@example.com',
        date: '2026-12-01T12:00:00Z',
        subject: 'A commit without a linked account',
      },
    ],
  });
  await expect(page.locator('.commit-row .graph-avatar')).toHaveAttribute(
    'href',
    'https://avatars.githubusercontent.com/u/789?v=4',
  );
  await expect(page.locator('.commit-row .graph-avatar')).toHaveAttribute('data-loaded', 'true');
  await page.getByRole('button', { name: /A commit without a linked account/ }).click();
  await expect(page.locator('.author-card img')).toHaveAttribute(
    'src',
    'https://avatars.githubusercontent.com/u/789?v=4',
  );
  await page.screenshot({ path: 'test-results/history-profile-avatar.png' });
});

test('branch canvas keeps avatars, lane colours and selection aligned after resizing', async ({
  page,
}) => {
  await openWorkspace(page, { avatars: true });
  const history = page.locator('.history-panel');
  await expect(history.locator('.graph-lane-head', { hasText: 'main' })).toBeVisible();
  await expect(history.locator('.graph-lane-band').first()).toBeVisible();
  // The second lane fades out where its last branch joins, then stays empty.
  const bands = (row: number) =>
    history.locator('.commit-row').nth(row).locator('.graph-lane-band');
  await expect(bands(8).nth(1)).not.toHaveAttribute('fill', /^url/);
  await expect(bands(9).nth(1)).toHaveAttribute('fill', /^url/);
  await expect(bands(10)).toHaveCount(1);
  await expect(history.locator('.commit-row .graph-avatar').first()).toBeVisible();
  const row = history.locator('.commit-row').nth(1);
  await row.click();
  await expect(row).toHaveClass(/selected/);
  await expect(row.locator('.graph-selection-halo')).toBeVisible();
  await history.getByRole('separator', { name: 'Resize graph column' }).focus();
  await page.keyboard.press('ArrowLeft');
  const graph = page.getByLabel('Commit history', { exact: true });
  await graph.focus();
  await page.keyboard.press('ArrowDown');
  await expect(history.locator('.commit-row').nth(2)).toHaveClass(/selected/);
  await history.screenshot({ path: 'test-results/history-canvas-dark.png' });
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await history.screenshot({ path: 'test-results/history-canvas-light.png' });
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

test('history headings stay on one line and align with rows on smaller screens', async ({
  page,
}) => {
  await openWorkspace(page);
  for (const width of [1440, 1200, 1100]) {
    await page.setViewportSize({ width, height: 920 });
    const headings = await page.locator('.table-heading > span').all();
    const boxes = await Promise.all(headings.map((heading) => heading.boundingBox()));
    expect(boxes).toHaveLength(5);
    for (const box of boxes) {
      expect(box!.y).toBe(boxes[0]!.y);
      expect(box!.height).toBe(boxes[0]!.height);
    }
    const row = page.locator('.commit-row').first();
    for (const [index, selector] of [
      [3, '.commit-author'],
      [4, 'time'],
    ] as const) {
      const cell = (await row.locator(selector).boundingBox())!;
      expect(Math.abs(boxes[index]!.x - cell.x)).toBeLessThanOrEqual(1);
      expect(boxes[index]!.width).toBeCloseTo(cell.width, 0);
    }
  }
  await page.locator('.history-panel').screenshot({ path: 'test-results/history-narrow.png' });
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
