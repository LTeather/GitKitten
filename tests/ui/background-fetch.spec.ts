import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('background fetches show commits to pull without pulling', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    sessionStorage.setItem(
      'fixtureSettings',
      JSON.stringify({
        gitExecutable: 'git',
        githubClientId: '',
        recentRepositories: ['/projects/cat', '/projects/dog'],
        theme: 'dark',
        accentColor: '#ad98ff',
      }),
    );
  });
  await openWorkspace(page);
  const sync = page.locator('.sync-primary');
  // The fixture branch is two commits ahead, so it offers a push with its count.
  await expect(sync).toContainText('Push origin');
  await expect(sync.getByRole('img', { name: '2 commits to push' })).toBeVisible();

  await page.evaluate(() => {
    const state = (window as any).__gitkittenTest;
    state.commands = [];
    state.incoming = 3;
  });
  // Five minutes on, the open repository fetches in the background.
  await page.clock.runFor(5 * 60_000);
  await expect(sync).toContainText('Pull origin');
  await expect(
    sync.getByRole('img', { name: '3 commits to pull, 2 commits to push' }),
  ).toBeVisible();
  const commands: string[] = await page.evaluate(() => (window as any).__gitkittenTest.commands);
  expect(commands).toContain('remote_status');
  expect(commands).not.toContain('mutate');

  // Other recent projects show their counts beside their names.
  await page.locator('.repo-picker > summary').click();
  const dog = page.locator('.recent-menu-item', { hasText: 'dog' });
  await expect(dog.getByRole('img', { name: '4 commits to pull' })).toBeVisible();

  // Files edited elsewhere show once the window is used again, without a fetch.
  const changes = dog.getByRole('img', { name: 'Uncommitted changes' });
  await expect(changes).toHaveCount(0);
  await page.evaluate(() => {
    (window as any).__gitkittenTest.projectCounts['/projects/dog'].dirty = true;
  });
  await page.clock.runFor(31_000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(changes).toBeVisible();
  await page.screenshot({ path: 'test-results/background-fetch.png' });
});
