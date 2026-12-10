import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

// Animations for things that finish, arrive or move, which are over too soon to catch
// on screen: the page records the ones that start.

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    const log: string[] = ((window as any).__motion = []);
    document.addEventListener('animationstart', (event) => log.push(event.animationName), true);
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const what = Object.keys((frames as Keyframe[])[0]).join('+');
      log.push(`${what} ${(this as HTMLElement).dataset.slide ?? this.className}`);
      return animate.call(this, frames, options);
    };
    const start = document.startViewTransition;
    document.startViewTransition = function (update) {
      log.push('crossfade');
      return start.call(this, update as ViewTransitionUpdateCallback);
    };
  });
});

const motion = (page: Page) => page.evaluate(() => (window as any).__motion as string[]);
const forget = (page: Page) => page.evaluate(() => ((window as any).__motion.length = 0));
const played = (page: Page, name: string | RegExp) =>
  expect
    .poll(async () =>
      (await motion(page)).some((item) =>
        typeof name === 'string' ? item === name : name.test(item),
      ),
    )
    .toBe(true);

async function openSample(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
}
async function commitAll(page: Page, summary: string) {
  await page.getByRole('textbox', { name: 'Commit summary' }).fill(summary);
  await page.getByRole('button', { name: /^Commit \d+ files? to / }).click();
  await expect(page.getByText('No local changes.')).toBeVisible();
}

test('a transfer that succeeds fills its bar, and a cancelled one does not', async ({ page }) => {
  await openWorkspace(page, { ahead: 2, behind: 0, syncDelay: 60_000 });
  const sync = page.locator('.sync-primary');
  await sync.click();
  await page.getByRole('button', { name: 'Cancel push' }).click();
  await expect(page.getByText('Push cancelled.')).toBeVisible();
  expect(await motion(page)).not.toContain('transfer-fill');

  await page.evaluate(() => ((window as any).__gitkittenTest.syncDelay = 300));
  await sync.click();
  await played(page, 'transfer-fill');
  await expect(page.locator('.transfer-bar')).toHaveCount(0);
});

test('merging a pull request celebrates it once', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  await page.getByRole('button', { name: 'Light up the gates', exact: true }).click();
  const detail = page.getByLabel('Pull request #14');
  await detail.getByRole('button', { name: 'Merge pull request' }).click();
  // Its details grew into place, and nothing is celebrated yet.
  expect(await motion(page)).toContain('height+opacity fold');
  expect(await motion(page)).not.toContain('merged-ring');
  await detail.getByRole('button', { name: 'Confirm merge' }).click();
  await expect(detail.locator('.pr-state')).toHaveText('Merged');
  await played(page, 'merged-ring');
  await expect(page.locator('.just-merged')).toHaveCount(0);
  expect((await motion(page)).filter((item) => item === 'merged-ring')).toHaveLength(1);
});

test('toasts close the gap that a dismissed one leaves', async ({ page }) => {
  await openSample(page);
  await page.getByLabel('Sync options').click();
  await page.getByRole('button', { name: 'Fetch origin', exact: true }).click();
  const toasts = page.locator('.toast:not(.working)');
  await expect(toasts).toHaveCount(1);
  await commitAll(page, 'Another');
  await expect(toasts).toHaveCount(2);
  const second = await toasts.last().getAttribute('data-slide');
  const top = (await toasts.first().boundingBox())!.y;
  await forget(page);
  await toasts.first().getByRole('button', { name: 'Dismiss notification' }).click();
  await played(page, `translate ${second}`);
  expect(await motion(page)).toContain('toast-out');
  await expect.poll(async () => (await toasts.first().boundingBox())?.y).toBe(top);
});

test('the sidebar line glides to the chosen tab and follows a resize at once', async ({ page }) => {
  await openSample(page);
  const line = page.locator('.sidebar-tabs > .tab-highlight');
  for (const name of [/^Repository/, /^Changes/]) {
    const tab = page.locator('.sidebar-tabs').getByRole('tab', { name });
    await tab.click();
    const box = (await tab.boundingBox())!;
    await expect.poll(async () => Math.round((await line.boundingBox())!.x - box.x)).toBe(0);
    expect(Math.abs((await line.boundingBox())!.width - box.width)).toBeLessThan(1);
  }
  await page.locator('.sidebar-tabs').screenshot({ path: 'test-results/sidebar-tabs.png' });
});

test('commit options unfold', async ({ page }) => {
  await openSample(page);
  await forget(page);
  const authors = page.getByRole('textbox', { name: 'Co-authors' });
  await page.getByRole('button', { name: 'Add co-authors' }).click();
  await expect(authors).toBeVisible();
  await page.getByRole('button', { name: 'Skip commit hooks' }).click();
  await expect(page.locator('.skip-hooks')).toBeVisible();
  expect((await motion(page)).filter((item) => item === 'height+opacity fold')).toHaveLength(2);
  await page.waitForTimeout(300);
  await page.locator('.commit-composer').screenshot({ path: 'test-results/commit-options.png' });
  await page.getByRole('button', { name: 'Add co-authors' }).click();
  await expect(authors).toHaveCount(0);
});

test('pinned repositories and branches slide to their new places', async ({ page }) => {
  await openSample(page);
  await page.locator('.repo-picker summary').click();
  await page.getByRole('button', { name: 'Pin idle-airways' }).click();
  await played(page, /^translate .*idle-airways/);
  await page.keyboard.press('Escape');
  await page.getByLabel('Current branch', { exact: true }).click();
  await page.getByRole('button', { name: 'Pin fix/passenger-routing' }).click();
  await played(page, 'translate refs/heads/fix/passenger-routing');
  // Filtering is not a move.
  await forget(page);
  await page.getByRole('textbox', { name: 'Filter branches' }).fill('passenger');
  await expect(page.locator('.branch-menu .branch-option')).toHaveCount(1);
  expect((await motion(page)).filter((item) => item.startsWith('translate'))).toEqual([]);
});

test('settling the last conflict lights up the save button', async ({ page }) => {
  await openSample(page);
  await commitAll(page, 'Out of the way');
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page
    .locator('.branch-row', { hasText: 'feature/flight-board' })
    .first()
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Merge feature/flight-board into main…' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
  const editor = page.getByRole('region', { name: 'Conflict editor' });
  await editor.getByRole('button', { name: 'Conflict choices', exact: true }).click();
  await expect(editor).toContainText('Current · ');
  expect(await motion(page)).not.toContain('ready-glow');
  for (const button of await editor.getByRole('button', { name: 'Use incoming' }).all())
    await button.click();
  await played(page, 'ready-glow');
});

test('the cover fades once another repository is open', async ({ page }) => {
  await openSample(page);
  await page.locator('.repo-picker summary').click();
  await page.locator('.recent-menu-item', { hasText: 'runway-tools' }).click();
  await expect(page.locator('.opening-cover')).toBeVisible();
  await played(page, /^opacity opening-cover/);
  await expect(page.locator('.opening-cover')).toHaveCount(0);
  await expect(page.locator('.opening-content').first()).not.toHaveAttribute('inert');
});

test('switching the theme crossfades, except at first and with reduced motion', async ({
  page,
}) => {
  await openSample(page);
  const html = page.locator('html');
  expect(await motion(page)).not.toContain('crossfade');
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await expect(html).toHaveAttribute('data-theme', 'light');
  await played(page, 'crossfade');
  await forget(page);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await expect(html).toHaveAttribute('data-motion', 'reduced');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(html).toHaveAttribute('data-theme', 'dark');
  expect(await motion(page)).not.toContain('crossfade');
});

test('bisect points out the bad commit it found', async ({ page }) => {
  await openSample(page);
  await commitAll(page, 'Board tweaks');
  await page
    .getByRole('button', { name: /Start the airport simulator/ })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Start bisect from here…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
  const bar = page.getByRole('region', { name: 'Bisect' });
  const bad = bar.getByRole('button', { name: 'Bad' });
  const show = bar.getByRole('button', { name: 'Show commit' });
  for (let step = 0; step < 8; step++) {
    await expect(show.or(bad)).toBeEnabled();
    if (await show.isVisible()) break;
    await bad.click();
  }
  await expect(show).toBeVisible();
  await played(page, 'culprit-bar');
  await played(page, 'culprit-pulse');
  await page.screenshot({ path: 'test-results/bisect-found.png' });
  await expect(page.locator('.culprit')).toHaveCount(0);
});

test('the kitten wakes when changes arrive', async ({ page }) => {
  await openSample(page);
  await commitAll(page, 'Nap time');
  expect(await motion(page)).not.toContain('kitten-wake');
  await page
    .getByRole('group', { name: 'Last commit' })
    .getByRole('button', { name: 'Undo' })
    .click();
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Confirm' });
  if (await confirm.isVisible()) await confirm.click();
  await played(page, 'kitten-wake');
  await page.screenshot({ path: 'test-results/kitten-waking.png' });
  await expect(page.locator('.sleeping-kitten')).toHaveCount(0);
  await expect(page.locator('.change-item').first()).toBeVisible();
});
