import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

const toast = (page: Page, text: string) =>
  page.getByRole('region', { name: 'Notifications' }).getByRole('status').filter({ hasText: text });

const writes = (page: Page) => page.evaluate(() => (window as any).__gitkittenTest.pullWrites);

async function openPulls(page: Page, options: Record<string, unknown> = {}) {
  await openWorkspace(page, options);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  await expect(page.getByRole('button', { name: 'A better flight board' })).toBeVisible();
}

async function openDetail(page: Page, options: Record<string, unknown> = {}) {
  await openPulls(page, options);
  await page.getByRole('button', { name: 'A better flight board' }).click();
  const detail = page.getByLabel('Pull request #7');
  await expect(detail).toContainText('feature/board');
  return detail;
}

test('creates a pull request from the pushed current branch', async ({ page }) => {
  await openPulls(page, {
    branch: 'feature/flight-board',
    upstream: 'origin/feature/flight-board',
    ahead: 0,
  });
  await page.getByRole('button', { name: 'New pull request' }).click();
  const form = page.locator('.pr-form');
  await expect(form).toContainText('feature/flight-board into main');
  const create = form.getByRole('button', { name: 'Create pull request' });
  await expect(create).toBeDisabled();
  await form.getByRole('textbox', { name: 'Title' }).fill('  Live flight board  ');
  await form.getByRole('textbox', { name: 'Description' }).fill('Shows departures.');
  await form.getByRole('checkbox', { name: 'Create as draft' }).check();
  await form.getByRole('button', { name: 'Create draft pull request' }).click();

  await expect(form).toBeHidden();
  expect(await writes(page)).toEqual([
    {
      owner: 'kitten',
      repo: 'cat',
      request: {
        action: 'create',
        title: 'Live flight board',
        body: 'Shows departures.',
        head: 'feature/flight-board',
        base: 'main',
        draft: true,
      },
    },
  ]);
});

test('asks to push before creating a pull request', async ({ page }) => {
  await openPulls(page, { ahead: 2 });
  await page.getByRole('button', { name: 'New pull request' }).click();
  const form = page.locator('.pr-form');
  await expect(form).toContainText('2 local commits are not pushed yet');
  await form.getByRole('textbox', { name: 'Title' }).fill('Anything');
  await expect(form.getByRole('button', { name: 'Create pull request' })).toBeDisabled();

  await page.evaluate(() => Object.assign((window as any).__gitkittenTest, { upstream: null }));
  await form.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Refresh repository' }).click();
  await page.getByRole('button', { name: 'New pull request' }).click();
  await expect(form).toContainText('Push main to origin first');
  expect(await writes(page)).toEqual([]);
});

test('reviews a pull request and shows its changed files', async ({ page }) => {
  const detail = await openDetail(page);
  await detail.getByRole('button', { name: /src\/components\/FlightBoard.tsx/ }).click();
  await expect(detail.locator('.patch-view')).toContainText("+const title = 'Live departures';");

  const comment = detail.getByRole('button', { name: 'Comment', exact: true });
  await expect(comment).toBeDisabled();
  await detail.getByRole('button', { name: 'Approve' }).click();
  await expect(toast(page, 'Approved.')).toBeVisible();
  await detail.getByRole('textbox', { name: 'Review comment' }).fill('Please add a test.');
  await detail.getByRole('button', { name: 'Request changes' }).click();
  await expect(toast(page, 'Changes requested.')).toBeVisible();
  await expect(detail.getByRole('textbox', { name: 'Review comment' })).toBeEmpty();

  expect((await writes(page)).map((write: any) => write.request)).toEqual([
    { action: 'review', number: 7, event: 'APPROVE', body: '' },
    { action: 'review', number: 7, event: 'REQUEST_CHANGES', body: 'Please add a test.' },
  ]);
});

test('your own pull request can only be commented on', async ({ page }) => {
  const detail = await openDetail(page, { pull: { user: { login: 'kitten-developer' } } });
  await expect(detail.getByRole('button', { name: 'Approve' })).toBeDisabled();
  await expect(detail.getByRole('button', { name: 'Request changes' })).toBeDisabled();
});

test('merges only after confirmation and only the reviewed head', async ({ page }) => {
  const detail = await openDetail(page);
  // The repository allows squash only, so merge commits are not offered.
  const method = detail.getByRole('button', { name: 'Merge method' });
  await method.click();
  await expect(
    page.getByRole('menu', { name: 'Merge method', exact: true }).getByRole('menuitemradio'),
  ).toHaveText(['Squash and merge']);
  await page.keyboard.press('Escape');
  await detail.getByRole('button', { name: 'Merge pull request' }).click();
  const confirm = detail.getByRole('group', { name: 'Confirm merge' });
  await expect(confirm).toContainText('Squash and merge #7 into main');
  await expect(confirm).toContainText('cccccccc');
  expect(await writes(page)).toEqual([]);
  await confirm.getByRole('button', { name: 'Confirm merge' }).click();

  await expect(toast(page, 'Merged into main')).toBeVisible();
  await expect(detail.locator('.pr-state')).toHaveText('Merged');
  await expect(detail.getByRole('button', { name: 'Merge pull request' })).toHaveCount(0);
  expect((await writes(page)).map((write: any) => write.request)).toEqual([
    { action: 'merge', number: 7, method: 'squash', sha: 'c'.repeat(40) },
  ]);
});

for (const [pull, reason] of [
  [{ draft: true }, 'Draft pull requests must be marked ready'],
  [{ mergeable: false, mergeable_state: 'dirty' }, 'has conflicts'],
  [{ mergeable: null }, 'still checking'],
  [{ mergeable_state: 'blocked' }, 'Required reviews or checks'],
] as const) {
  test(`explains why a pull request cannot merge: ${reason}`, async ({ page }) => {
    const detail = await openDetail(page, { pull });
    await expect(detail.locator('.pr-blocker')).toContainText(reason);
    await expect(detail.getByRole('button', { name: 'Merge pull request' })).toBeDisabled();
  });
}

test('turns auto-merge on and off when reviews or checks are still missing', async ({ page }) => {
  const detail = await openDetail(page, {
    pull: { mergeable_state: 'blocked' },
    allowAutoMerge: true,
  });
  await expect(detail.locator('.pr-blocker')).toContainText('Required reviews or checks');
  await expect(detail.getByRole('button', { name: 'Merge pull request' })).toHaveCount(0);
  await detail.getByRole('button', { name: 'Merge when ready' }).click();
  await expect(toast(page, 'GitHub will merge this once reviews and checks pass')).toBeVisible();

  const auto = detail.getByRole('group', { name: 'Auto-merge' });
  await expect(auto).toContainText('Auto-merge is on (Squash and merge)');
  await expect(detail.getByRole('button', { name: 'Merge when ready' })).toHaveCount(0);
  await auto.getByRole('button', { name: 'Turn off auto-merge' }).click();
  await expect(toast(page, 'Turned off auto-merge')).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Merge when ready' })).toBeVisible();
  expect((await writes(page)).map((write: any) => write.request)).toEqual([
    { action: 'auto_merge', number: 7, enable: true, method: 'squash', sha: 'c'.repeat(40) },
    { action: 'auto_merge', number: 7, enable: false },
  ]);
});

test('offers no auto-merge where the repository does not allow it', async ({ page }) => {
  const detail = await openDetail(page, { pull: { mergeable_state: 'blocked' } });
  await expect(detail.locator('.pr-blocker')).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Merge when ready' })).toHaveCount(0);
});

test('marks files viewed, folds them and counts them', async ({ page }) => {
  const detail = await openDetail(page);
  const file = 'src/components/FlightBoard.tsx';
  await expect(detail.locator('.pr-viewed-count')).toHaveText('0 of 1 viewed');
  await detail.getByRole('button', { name: new RegExp(file) }).click();
  await expect(detail.locator('.patch-view')).toBeVisible();

  await detail.getByRole('checkbox', { name: `Viewed ${file}` }).check();
  await expect(detail.locator('.pr-viewed-count')).toHaveText('1 of 1 viewed');
  await expect(detail.locator('.patch-view')).toHaveCount(0);
  await detail.getByRole('checkbox', { name: `Viewed ${file}` }).uncheck();
  await expect(detail.locator('.pr-viewed-count')).toHaveText('0 of 1 viewed');
  expect((await writes(page)).map((write: any) => write.request)).toEqual([
    { action: 'viewed', number: 7, path: file, viewed: true },
    { action: 'viewed', number: 7, path: file, viewed: false },
  ]);
});

test('says when a viewed file changed and undoes a mark GitHub refuses', async ({ page }) => {
  const file = 'src/components/FlightBoard.tsx';
  const detail = await openDetail(page, {
    viewed: { viewed: [], dismissed: [file], complete: true },
  });
  await expect(detail.locator('.pr-file-changed')).toHaveText('Changed');
  await page.evaluate(() => Object.assign((window as any).__gitkittenTest, { failViewed: true }));
  await detail.getByRole('checkbox', { name: `Viewed ${file}` }).click();
  await expect(page.getByRole('alert')).toContainText('Viewed marks are unavailable');
  await expect(detail.getByRole('checkbox', { name: `Viewed ${file}` })).not.toBeChecked();
});

test('shows who reviewed and the whole conversation', async ({ page }) => {
  const at = (index: number) => new Date(Date.UTC(2026, 10, 1) + index * 60_000).toISOString();
  const detail = await openDetail(page, {
    reviews: [
      {
        id: 1,
        user: { login: 'calico' },
        state: 'APPROVED',
        body: 'Ship **it**',
        submitted_at: at(500),
      },
      { id: 2, user: null, state: 'CHANGES_REQUESTED', body: '', submitted_at: at(501) },
    ],
    discussion: Array.from({ length: 130 }, (_, index) => ({
      id: index,
      user: { login: 'tabby-reviewer' },
      body: `Message ${index + 1}.`,
      created_at: at(index),
    })),
  });
  const standing = detail.getByRole('list', { name: 'Reviews' });
  await expect(standing.getByRole('listitem')).toHaveText([
    'calico approved',
    'ghost requested changes',
  ]);
  const messages = detail.locator('.issue-comment');
  // 130 comments take two pages.
  await expect(messages).toHaveCount(132);
  await expect(messages.nth(129)).toContainText('Message 130.');
  await expect(messages.nth(130)).toContainText('calico approved');
  await expect(messages.nth(130).locator('strong', { hasText: 'it' })).toBeVisible();
  await expect(messages.nth(131)).toContainText('ghost requested changes');
});

test('says when part of the conversation could not be loaded', async ({ page }) => {
  const detail = await openDetail(page, {
    failedResource: 'pull_reviews',
    discussion: [
      { id: 1, user: { login: 'calico' }, body: 'Hi.', created_at: '2026-12-04T12:00:00Z' },
    ],
  });
  await expect(detail).toContainText('Some comments or reviews could not be loaded.');
  await expect(detail.locator('.issue-comment')).toContainText('Hi.');
});

test('loads the files of a long pull request in steps', async ({ page }) => {
  const detail = await openDetail(page, {
    pull: { changed_files: 150 },
    pullFiles: Array.from({ length: 150 }, (_, index) => ({
      filename: `src/file-${index}.ts`,
      status: 'modified',
      additions: 1,
      deletions: 0,
    })),
  });
  await expect(detail.locator('.pr-file')).toHaveCount(100);
  await detail.getByRole('button', { name: 'Load more files (100 of 150)' }).click();
  await expect(detail.locator('.pr-file')).toHaveCount(150);
  await expect(detail.getByRole('button', { name: /Load more files/ })).toHaveCount(0);
});
