import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('protected commits keep drafts on cancel and continue only after the warning', async ({
  page,
}) => {
  await openWorkspace(page, {
    branchPolicy: {
      protected: true,
      rules: ['pull_request', 'required_status_checks'],
      rulesAvailable: true,
      rulesTruncated: false,
    },
  });
  await expect(page.locator('.branch-protection')).toContainText('Protected branch');
  await page.getByPlaceholder('Summary (required)').fill('Protected commit');
  await page.getByRole('button', { name: /Commit.*main/ }).click();
  const warning = page.getByRole('dialog', { name: 'Protected branch', exact: true });
  await expect(warning).toContainText('Pull requests required');
  await expect(warning).toContainText('Status checks required');
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toEqual([]);
  await page.screenshot({ path: 'test-results/protected-branch.png' });
  await warning.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByPlaceholder('Summary (required)')).toHaveValue('Protected commit');
  await page.getByRole('button', { name: /Commit.*main/ }).click();
  await warning.getByRole('button', { name: 'Commit here', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__gitkittenTest.mutations.map((r: any) => r.action)),
    )
    .toContain('commit_selected');
});

test('the merge dialog previews conflicts and clean merges without mutations', async ({ page }) => {
  await openWorkspace(page, { mergeConflicts: ['src/Gate.tsx', 'src/Board.tsx'] });
  await expect(page.locator('.repository-checks')).toHaveCount(0);
  await page.getByLabel('Current branch', { exact: true }).click();
  await page.getByRole('button', { name: 'Choose a branch to merge into main' }).click();
  const dialog = page.getByRole('dialog', { name: 'Merge into main' });
  await dialog.getByRole('option', { name: /feature\/flight-board/ }).click();
  const preview = dialog.getByRole('region', { name: 'Merge preview' });
  await expect(preview).toContainText('2 conflicting files');
  await preview.getByText('Show files', { exact: true }).click();
  await expect(preview).toContainText('src/Gate.tsx');
  await page.screenshot({ path: 'test-results/merge-preview.png' });
  expect(await page.evaluate(() => (window as any).__gitkittenTest.mutations)).toEqual([]);
});

test('the merge dialog reports a clean merge preview', async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel('Current branch', { exact: true }).click();
  await page.getByRole('button', { name: 'Choose a branch to merge into main' }).click();
  const dialog = page.getByRole('dialog', { name: 'Merge into main' });
  await dialog.getByRole('option', { name: /feature\/flight-board/ }).click();
  await expect(dialog.getByRole('region', { name: 'Merge preview' })).toContainText('No conflicts');
});

test('large history and whole-file diffs keep DOM and memory bounded', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const started = Date.now();
  await openWorkspace(page, { largeHistory: true, largeDiff: true });
  expect(Date.now() - started).toBeLessThan(15000);
  expect(await page.locator('.commit-row').count()).toBeLessThan(100);
  const graph = page.locator('.graph-scroll');
  await graph.evaluate((node) => (node.scrollTop = node.scrollHeight));
  await expect(page.locator('.commit-row').last()).toContainText('Large history commit 49999');
  await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
  const diff = page.getByRole('region', { name: 'File diff' });
  await expect(diff.locator('.virtual-diff-row').first()).toBeVisible();
  expect(await diff.locator('.virtual-diff-row').count()).toBeLessThan(100);
  // Scrolled fully right, the first rows' tints still reach the edge of the view.
  const reach = await diff.locator('.diff-content').evaluate((node) => {
    node.scrollLeft = node.scrollWidth;
    const row = node.querySelector('.diff-line.add')!.getBoundingClientRect();
    const result = {
      overflow: node.scrollWidth - node.clientWidth,
      right: row.right - node.getBoundingClientRect().left - node.clientWidth,
    };
    node.scrollLeft = 0;
    return result;
  });
  expect(reach.overflow).toBeGreaterThan(500);
  expect(reach.right).toBeGreaterThanOrEqual(-1);
  await diff.locator('.diff-content').evaluate((node) => (node.scrollTop = node.scrollHeight));
  await expect(diff.locator('.diff-line').last()).toContainText('row50000');
  const lastLine = diff.getByRole('checkbox', {
    name: 'Include added line 50000 in commit',
    exact: true,
  });
  await lastLine.focus();
  await page.keyboard.press('Space');
  await expect(lastLine).not.toBeChecked();
  await diff.getByRole('button', { name: 'Split diff', exact: true }).click();
  await diff.locator('.diff-content').evaluate((node) => (node.scrollTop = node.scrollHeight));
  await expect(diff.locator('.split-row').last()).toContainText('row50000');
  await expect(
    diff.getByRole('checkbox', { name: 'Include added line 50000 in commit', exact: true }),
  ).not.toBeChecked();
  const session = await page.context().newCDPSession(page);
  await session.send('Performance.enable');
  const metrics = await session.send('Performance.getMetrics');
  const heap = metrics.metrics.find((metric) => metric.name === 'JSHeapUsedSize')!.value / 1048576;
  console.log(
    `Large repo browser: ${heap.toFixed(1)} MiB JS heap, ${await diff.locator('.virtual-diff-row').count()} diff rows`,
  );
  expect(heap).toBeLessThan(250);
  expect(errors).toEqual([]);
  await page.screenshot({ path: 'test-results/large-repository.png' });
});
