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
    state.refreshDelay = 1000;
  });
  await refresh.click();
  // Let one debounced event arrive during the slow read, then queue a second.
  await page.evaluate(async () => {
    const state = (window as any).__gitkittenTest;
    await state.emitRepositoryChange();
    await new Promise((resolve) => setTimeout(resolve, 500));
    await state.emitRepositoryChange();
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
