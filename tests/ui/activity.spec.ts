import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';
import { chooseChoice } from './choice';

test('paginates activity and combines filters without background fetches', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'gitkitten.activity',
      JSON.stringify(
        Array.from({ length: 26 }, (_, index) => ({
          id: `activity-${index}`,
          at: new Date(Date.UTC(2026, 11, 6, 12, 30 - index)).toISOString(),
          path: index % 2 ? '/projects/dog' : '/projects/cat',
          action: index === 0 ? 'background fetch' : index % 2 ? 'push' : 'fetch',
          state: index % 3 ? 'success' : 'failure',
          message: '',
        })),
      ),
    );
  });
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Activity log' }).click();
  const log = page.getByRole('dialog', { name: 'Activity log' });
  const rows = log.getByRole('list', { name: 'Git operations' }).getByRole('listitem');
  await expect(rows).toHaveCount(10);
  await expect(log).not.toContainText('background fetch');
  await expect(log.getByRole('status')).toHaveText('1–10 of 25 operations');
  await expect(log.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await log.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(log.getByRole('status')).toHaveText('11–20 of 25 operations');
  await log.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(rows).toHaveCount(5);
  await expect(log.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
  await log.getByRole('button', { name: 'Previous' }).click();
  await expect(log.getByRole('status')).toHaveText('11–20 of 25 operations');
  await chooseChoice(log.getByRole('button', { name: 'Repository:' }), '/projects/dog');
  await expect(log.getByRole('status')).toHaveText('1–10 of 13 operations (25 total)');
  await chooseChoice(log.getByRole('button', { name: 'Status:' }), 'failure');
  await expect(rows).toHaveCount(4);
  await expect(log.locator('.activity-state')).toHaveText(['Failed', 'Failed', 'Failed', 'Failed']);
  await chooseChoice(log.getByRole('button', { name: 'Operation:' }), 'fetch');
  await expect(log).toContainText('No operations match your filters.');
  await log.getByRole('button', { name: 'Reset filters' }).click();
  await log.getByRole('searchbox', { name: 'Search activity' }).fill('DOG');
  await expect(log.getByRole('status')).toHaveText('1–10 of 13 operations (25 total)');
  await log.getByRole('button', { name: 'Reset filters' }).click();
  await page.screenshot({ path: 'test-results/activity-pagination.png' });
  await page.setViewportSize({ width: 800, height: 700 });
  await page.screenshot({ path: 'test-results/activity-pagination-compact.png' });
  expect(await log.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await log.getByRole('button', { name: 'Next', exact: true }).click();
  await log.getByRole('button', { name: 'Clear activity' }).click();
  await expect(log).toContainText('No operations recorded yet.');
  await expect(log).toContainText('Page 1 of 1');
  await expect(log.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
});
