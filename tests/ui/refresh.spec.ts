import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('watcher bursts coalesce behind a slow refresh and then settle without network mutations', async ({
  page,
}) => {
  await openWorkspace(page);
  const refresh = page.getByRole('button', { name: 'Refresh repository' });
  await expect(refresh).toBeEnabled();
  await page.evaluate(() => {
    const state = (window as any).__gitkittenTest;
    state.commands = [];
    state.refreshHold = new Promise((resolve) => (state.releaseRefresh = resolve));
  });
  await refresh.click();
  // Two events, each past its 400 ms debounce, arrive while the first read is held.
  // Page timers run in order, so this holds however busy the machine is.
  await page.evaluate(async () => {
    const state = (window as any).__gitkittenTest;
    await state.emitRepositoryChange();
    await new Promise((resolve) => setTimeout(resolve, 500));
    await state.emitRepositoryChange();
    await new Promise((resolve) => setTimeout(resolve, 500));
    state.releaseRefresh();
  });
  await expect(refresh).toBeEnabled({ timeout: 6000 });
  const state = await page.evaluate(() => {
    const state = (window as any).__gitkittenTest;
    return { max: state.maxRefreshReads, commands: state.commands };
  });
  expect(state.max).toBe(2); // One snapshot and one history read; never overlapping refresh batches.
  expect(state.commands.filter((command: string) => command === 'repository')).toHaveLength(2);
  expect(state.commands.filter((command: string) => command === 'history')).toHaveLength(2);
  expect(state.commands).not.toContain('mutate');
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => (window as any).__gitkittenTest.commands.length)).toBe(
    state.commands.length,
  );
  await page.screenshot({ path: 'test-results/refresh-settled.png' });
});

test('edited files refresh without reading history, and wait while the window is hidden', async ({
  page,
}) => {
  await openWorkspace(page);
  await expect(page.getByRole('button', { name: 'Refresh repository' })).toBeEnabled();
  /** The reads that follow some events, once their 400 ms debounce has passed. */
  const reads = (events: string[], hidden = false) =>
    page.evaluate(
      async ([events, hidden]) => {
        const state = (window as any).__gitkittenTest;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        document.dispatchEvent(new Event('visibilitychange'));
        state.commands = [];
        for (const event of events) await state[event]();
        await new Promise((resolve) => setTimeout(resolve, 700));
        return state.commands.filter((name: string) => ['repository', 'history'].includes(name));
      },
      [events, hidden] as const,
    );
  // Any reads left over from opening it.
  await reads([]);
  expect(await reads(['emitFilesChange'])).toEqual(['repository']);
  // A commit among the edits still counts, whichever comes last.
  expect(await reads(['emitRepositoryChange', 'emitFilesChange'])).toEqual([
    'repository',
    'history',
  ]);
  expect(await reads(['emitRepositoryChange'], true)).toEqual([]);
  expect(await reads(['emitFilesChange'], true)).toEqual([]);
  // Seen again, it catches up at once, on everything that happened.
  await page.evaluate(() => ((window as any).__gitkittenTest.commands = []));
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__gitkittenTest.commands.filter((name: string) =>
          ['repository', 'history'].includes(name),
        ),
      ),
    )
    .toEqual(['repository', 'history']);
});
