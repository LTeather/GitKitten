import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('local repository menu groups clones by remote owner and keeps local repositories', async ({
  page,
}) => {
  await page.addInitScript(() => {
    sessionStorage.setItem(
      'fixtureSettings',
      JSON.stringify({
        recentRepositories: [
          '/projects/cat',
          '/projects/tower',
          '/projects/hangar',
          '/projects/gates',
          '/projects/boarding',
          '/projects/runway',
          '/projects/local',
        ],
        editor: 'vscode',
      }),
    );
  });
  await openWorkspace(page, {
    repositoryRemotes: {
      '/projects/cat': { owner: 'kitten', repo: 'cat', remote: 'origin' },
      '/projects/boarding': { owner: 'airways', repo: 'boarding', remote: 'origin' },
      '/projects/runway': { owner: 'airways', repo: 'runway', remote: 'origin' },
    },
  });
  await page.locator('.repo-picker summary').click();
  // The last ones opened come first, without the current one, and are listed only once.
  const recent = page.getByRole('group', { name: 'Recent repositories', exact: true });
  await expect(recent.locator('.recent-menu-item > span:first-child')).toHaveText([
    'tower',
    'hangar',
    'gates',
  ]);
  await expect(page.locator('.repo-picker .recent-menu-item')).toHaveCount(7);
  const airways = page.getByRole('group', { name: 'airways repositories', exact: true });
  await expect(airways.locator('.recent-menu-item > span:first-child')).toHaveText([
    'boarding',
    'runway',
  ]);
  await expect(
    page.getByRole('group', { name: 'kitten repositories' }).locator('.recent-menu-item'),
  ).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('group', { name: 'Other repositories' })).toContainText('local');
  await airways.getByRole('button', { name: 'Pin runway', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Pinned repositories' })).toContainText('runway');
  await expect(airways.locator('.recent-menu-item > span:first-child')).toHaveText(['boarding']);
  await page.screenshot({ path: 'test-results/repository-owner-groups.png' });
  await airways.locator('.recent-menu-item').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.repo-picker strong')).toHaveText('boarding');
});

test('clone list groups owners across pages and filters by owner or repository', async ({
  page,
}) => {
  const repositories = Array.from({ length: 51 }, (_, index) => {
    const owner = index === 50 ? 'airways' : 'kitten';
    const name = index === 50 ? 'boarding' : `project-${index}`;
    return {
      id: index,
      full_name: `${owner}/${name}`,
      private: index !== 0,
      clone_url: `https://github.com/${owner}/${name}.git`,
      ssh_url: `git@github.com:${owner}/${name}.git`,
    };
  });
  await openWorkspace(page, { cloneRepositories: repositories });
  await page.locator('.repo-picker summary').click();
  await page.getByRole('button', { name: 'Clone repository…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Clone a repository' });
  await expect(
    dialog.getByRole('list', { name: 'airways repositories', exact: true }),
  ).toBeVisible();
  const filter = dialog.getByRole('textbox', { name: 'Filter your repositories' });
  await filter.fill('airways');
  await expect(dialog.locator('.clone-owner-group')).toHaveCount(1);
  await expect(dialog.locator('.clone-list button')).toHaveText(['boarding']);
  await filter.fill('boarding');
  await dialog.getByRole('button', { name: 'airways/boarding', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('textbox', { name: 'Repository URL', exact: true })).toHaveValue(
    'https://github.com/airways/boarding.git',
  );
  await filter.fill('');
  await dialog
    .getByRole('button', { name: 'airways/boarding', exact: true })
    .locator('svg')
    .hover();
  await expect(page.getByRole('tooltip')).toHaveText('Private repository');
  await dialog
    .getByRole('button', { name: 'kitten/project-0', exact: true })
    .locator('svg')
    .hover();
  await expect(page.getByRole('tooltip')).toHaveText('Public repository');
  await page.screenshot({ path: 'test-results/clone-owner-groups.png' });
});

test('the repository menu starts a new repository', async ({ page }) => {
  await openWorkspace(page);
  await page.locator('.repo-picker > summary').click();
  await page.locator('.repo-picker .menu-popover').screenshot({
    path: 'test-results/repository-menu.png',
  });
  await page.getByRole('button', { name: 'New repository…', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'New repository' })).toBeVisible();
  await expect(page.locator('.repo-picker')).not.toHaveAttribute('open');
});
