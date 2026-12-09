import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('recovering a lost commit makes a branch at it or cherry-picks it', async ({ page }) => {
  await openWorkspace(page, {
    lostCommits: [
      {
        oid: 'a'.repeat(40),
        subject: 'Work the reset dropped',
        author: 'Alex Morgan',
        date: '2026-12-01T10:00:00Z',
        seen: '2026-12-02T10:00:00Z',
        reference: 'main',
        left: 'reset: moving to HEAD~1',
      },
    ],
  });
  await page.keyboard.press('Control+k');
  await page.keyboard.type('recover lost');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Recover lost commits' });
  await expect(dialog).toContainText('Work the reset dropped');
  await expect(dialog).toContainText('Left on main by reset');
  await dialog.getByRole('button', { name: 'Cherry-pick aaaaaaa' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__gitkittenTest.mutations))
    .toContainEqual(expect.objectContaining({ action: 'cherry_pick', value: 'a'.repeat(40) }));
});
