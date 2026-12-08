import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

const state = (page: Page, key: string) =>
  page.evaluate((key) => (window as any).__gitkittenTest[key], key);
const toast = (page: Page, text: string | RegExp) =>
  page.getByRole('status').filter({ hasText: text }).first();

async function open(page: Page, item: string, options = {}) {
  await openWorkspace(page, options);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.locator('.sidebar').getByRole('button', { name: item, exact: true }).click();
}
async function openPull(page: Page, options = {}) {
  await open(page, 'Pull requests', options);
  await page.getByRole('button', { name: 'A better flight board' }).click();
  const detail = page.getByLabel('Pull request #7');
  await expect(detail).toContainText('feature/board');
  return detail;
}
const lineComment = (id: number, login: string, body: string, reply?: number) => ({
  id,
  path: 'src/components/FlightBoard.tsx',
  line: 2,
  side: 'RIGHT',
  in_reply_to_id: reply,
  body,
  user: { login },
  created_at: '2026-12-04T12:00:00Z',
});
const said = (id: number, login: string, body: string) => ({
  id,
  body,
  user: { login },
  created_at: '2026-12-04T12:00:00Z',
});
const file = /src\/components\/FlightBoard.tsx/;

test('edits and deletes your own comments only', async ({ page }) => {
  const detail = await openPull(page, {
    discussion: [said(1, 'tabby-reviewer', 'Nice.'), said(2, 'kitten-developer', 'Thnaks!')],
  });
  const messages = detail.locator('.issue-comment');
  await expect(messages).toHaveCount(2);
  await expect(messages.first().getByRole('button', { name: 'Edit comment' })).toHaveCount(0);
  const own = messages.nth(1);
  await own.getByRole('button', { name: 'Edit comment' }).click();
  const field = own.getByRole('textbox', { name: 'Edit comment' });
  await expect(field).toHaveValue('Thnaks!');
  await field.fill('Thanks!');
  // A failure keeps what was written.
  await page.evaluate(() => ((window as any).__gitkittenTest.commentError = 'No access.'));
  await own.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('No access.').first()).toBeVisible();
  await expect(field).toHaveValue('Thanks!');
  await page.evaluate(() => ((window as any).__gitkittenTest.commentError = ''));
  await own.getByRole('button', { name: 'Save' }).click();
  await expect(own.locator('.markdown')).toHaveText('Thanks!');

  await own.getByRole('button', { name: 'Delete comment' }).click();
  const confirm = own.getByRole('group', { name: 'Confirm deletion' });
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(messages).toHaveCount(2);
  await own.getByRole('button', { name: 'Delete comment' }).click();
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(messages).toHaveCount(1);
  expect((await state(page, 'commentWrites')).slice(1)).toEqual([
    { action: 'edit', subject: 'issue_comment', id: 2, body: 'Thanks!' },
    { action: 'delete', subject: 'issue_comment', id: 2 },
  ]);
});

test('edits an issue and reacts to it', async ({ page }) => {
  await open(page, 'View issues');
  const card = page.locator('.github-card').filter({ hasText: '#12' }).first();
  await card.getByRole('button').first().click();
  const detail = page.getByLabel('Issue #12');
  await detail.getByRole('button', { name: 'Edit title and description' }).click();
  const form = page.getByRole('form', { name: 'Edit issue' });
  await form.getByRole('textbox', { name: 'Title' }).fill('Gates stay shut');
  await form.getByRole('textbox', { name: 'Description' }).fill('At **B7**.');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toBeHidden();
  expect((await state(page, 'issueWrites')).at(-1)).toEqual({
    action: 'edit',
    number: 12,
    title: 'Gates stay shut',
    body: 'At **B7**.',
  });

  const reactions = detail.getByRole('group', { name: 'Reactions' }).first();
  const choices = page.getByRole('group', { name: 'Choose a reaction' });
  const add = reactions.getByRole('button', { name: 'Add a reaction' });
  await add.click();
  await expect(choices.getByRole('button', { name: 'Thumbs up' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(add).toBeFocused();
  await expect(detail).toBeVisible();
  await add.click();
  await choices.getByRole('button', { name: 'Rocket' }).click();
  const rocket = reactions.getByRole('button', { name: 'Rocket: 1' });
  await expect(rocket).toHaveAttribute('aria-pressed', 'true');
  await rocket.click();
  await expect(rocket).toHaveCount(0);
  const sent = { action: 'react', subject: 'issue', id: 12, content: 'rocket' };
  expect(await state(page, 'commentWrites')).toEqual([
    { ...sent, remove: false },
    { ...sent, remove: true },
  ]);
});

test('sends line comments together with the review', async ({ page }) => {
  const detail = await openPull(page, {
    pull: {
      user: { login: 'tabby-reviewer' },
      head: { ref: 'feature/board', sha: 'a'.repeat(40) },
    },
  });
  await detail.getByRole('button', { name: file }).click();
  for (const [line, text] of [
    ['Comment on line 2', 'Why twelve?'],
    ['Comment on old line 1', 'I liked this.'],
  ]) {
    await detail.getByRole('button', { name: line, exact: true }).click();
    await detail.getByRole('textbox', { name: line, exact: true }).fill(text);
    await detail.getByRole('button', { name: 'Add to review' }).click();
  }
  const waiting = detail.getByRole('group', { name: 'Pending comments' });
  await expect(waiting).toContainText('2 comments will be sent with your review.');
  expect(await state(page, 'pullWrites')).toEqual([]);

  // Closing the pull request keeps them.
  await page.getByRole('button', { name: 'A better flight board' }).click();
  await expect(detail).toHaveCount(0);
  await page.getByRole('button', { name: 'A better flight board' }).click();
  const second = waiting.getByRole('group', { name: 'Pending comment' }).nth(1);
  await second.getByRole('button', { name: 'Edit pending comment' }).click();
  await second.getByRole('textbox', { name: 'Edit pending comment' }).fill('Keep it?');
  await second.getByRole('button', { name: 'Save' }).click();

  await detail.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(toast(page, 'Review sent.')).toBeVisible();
  await expect(waiting).toHaveCount(0);
  const path = 'src/components/FlightBoard.tsx';
  expect((await state(page, 'pullWrites')).map((write: any) => write.request)).toEqual([
    {
      action: 'review',
      number: 7,
      event: 'COMMENT',
      body: '',
      sha: 'a'.repeat(40),
      comments: [
        { path, line: 2, side: 'RIGHT', body: 'Why twelve?' },
        { path, line: 1, side: 'LEFT', body: 'Keep it?' },
      ],
    },
  ]);
});

test('resolves a review thread and opens it again', async ({ page }) => {
  const detail = await openPull(page, {
    lineComments: [
      lineComment(1, 'tabby-reviewer', 'Why twelve?'),
      lineComment(2, 'kitten-developer', 'There are twelve.', 1),
    ],
    talk: {
      reactions: [],
      threads: [{ id: 'T1', comments: [1, 2], resolved: false, resolvedBy: null, canChange: true }],
    },
  });
  await expect(detail).toContainText('1 unresolved thread');
  await detail.getByRole('button', { name: file }).click();
  const thread = detail.getByRole('group', { name: 'Comments by tabby-reviewer' });
  await thread.getByRole('button', { name: 'Resolve', exact: true }).click();
  const folded = thread.getByRole('button', { name: /Resolved by kitten-developer · 2 comments/ });
  await expect(folded).toHaveAttribute('aria-expanded', 'false');
  await expect(thread).not.toContainText('Why twelve?');
  await expect(detail).not.toContainText('unresolved thread');
  await folded.click();
  await expect(thread).toContainText('Why twelve?');
  await thread.getByRole('button', { name: 'Unresolve' }).click();
  await expect(detail).toContainText('1 unresolved thread');
  expect(await state(page, 'commentWrites')).toEqual([
    { action: 'resolve', thread: 'T1', resolved: true },
    { action: 'resolve', thread: 'T1', resolved: false },
  ]);
});

test('reacts to a review that has no reactions yet', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await page.keyboard.press('Control+4');
  await page.getByRole('button', { name: 'Light up the gates' }).click();
  const review = page.locator('.issue-comment').filter({ hasText: 'night shift' });
  const add = review.getByRole('button', { name: 'Add a reaction' });
  await add.scrollIntoViewIfNeeded();
  const before = await review.boundingBox();
  await add.click();
  const choices = page.getByRole('group', { name: 'Choose a reaction' });
  // It floats, so the comment keeps its size.
  await expect(choices).toBeInViewport({ ratio: 1 });
  expect(await review.boundingBox()).toEqual(before);
  await choices.getByRole('button', { name: 'Heart' }).click();
  const heart = review.getByRole('button', { name: 'Heart: 1' });
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await heart.click();
  await expect(heart).toHaveCount(0);
});
