import { expect, it } from 'vitest';
import {
  commentThreads,
  conversation,
  mergeBlocker,
  mergeMethods,
  reviewStates,
  type PullRequest,
} from './github';

const review = (id: number, login: string | null, state: string, hour: number, body = '') => ({
  id,
  user: login ? { login } : null,
  state,
  body,
  submitted_at: `2026-12-04T0${hour}:00:00Z`,
});

it('merges reviews and comments into one conversation', () => {
  const items = conversation(
    [
      review(1, 'calico', 'APPROVED', 3),
      review(2, 'calico', 'COMMENTED', 1),
      review(3, null, 'COMMENTED', 4, 'Nice'),
      { ...review(4, 'tabby', 'PENDING', 1, 'Draft'), submitted_at: null },
    ],
    [{ id: 1, user: { login: 'tabby' }, body: 'Hello', created_at: '2026-12-04T02:00:00Z' }],
  );
  expect(items.map((item) => [item.author, item.review, item.body])).toEqual([
    ['tabby', null, 'Hello'],
    ['calico', 'APPROVED', ''],
    ['ghost', 'COMMENTED', 'Nice'],
  ]);
});

it('knows where each reviewer stands', () => {
  expect(
    reviewStates([
      review(1, 'calico', 'CHANGES_REQUESTED', 1),
      review(2, 'calico', 'APPROVED', 2),
      // A later comment does not withdraw an approval.
      review(3, 'calico', 'COMMENTED', 3, 'Thanks'),
      review(4, 'tabby', 'CHANGES_REQUESTED', 1),
      review(5, 'siamese', 'DISMISSED', 1),
    ]),
  ).toEqual([
    { login: 'calico', approved: true },
    { login: 'tabby', approved: false },
  ]);
});

const pr = (overrides: Partial<PullRequest> = {}): PullRequest => ({
  number: 7,
  title: 'Title',
  html_url: 'https://github.com/cat/kitten/pull/7',
  body: null,
  draft: false,
  state: 'open',
  merged: false,
  mergeable: true,
  mergeable_state: 'clean',
  head: { ref: 'feature', sha: 'a'.repeat(40) },
  base: { ref: 'main' },
  user: { login: 'cat' },
  updated_at: '2026-12-04T00:00:00Z',
  ...overrides,
});

it('offers only the merge methods the repository allows', () => {
  expect(mergeMethods(null)).toEqual(['merge', 'squash', 'rebase']);
  expect(
    mergeMethods({ default_branch: 'main', allow_merge_commit: false, allow_rebase_merge: false }),
  ).toEqual(['squash']);
  expect(mergeMethods({ default_branch: 'main' })).toEqual(['merge', 'squash', 'rebase']);
});

it('explains why a pull request cannot merge', () => {
  expect(mergeBlocker(pr())).toBeNull();
  expect(mergeBlocker(pr({ mergeable_state: 'unstable' }))).toBeNull();
  expect(mergeBlocker(pr({ merged: true }))).toMatch(/merged/);
  expect(mergeBlocker(pr({ state: 'closed' }))).toMatch(/closed/);
  expect(mergeBlocker(pr({ draft: true }))).toMatch(/Draft/);
  expect(mergeBlocker(pr({ mergeable: null }))).toMatch(/still checking/);
  expect(mergeBlocker(pr({ mergeable: false }))).toMatch(/conflicts/);
  expect(mergeBlocker(pr({ mergeable_state: 'blocked' }))).toMatch(/Required/);
});

it('groups review comments into threads by file and line', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
  const comment = (
    id: number,
    path: string,
    line: number | null,
    side: 'LEFT' | 'RIGHT',
    minute: number,
    reply?: number,
  ) => ({
    id,
    body: `c${id}`,
    path,
    line,
    side,
    user: { login: 'cat' },
    created_at: at(minute),
    ...(reply ? { in_reply_to_id: reply } : {}),
  });
  const files = commentThreads([
    comment(3, 'a.ts', 4, 'RIGHT', 3, 1),
    comment(1, 'a.ts', 4, 'RIGHT', 1),
    comment(2, 'a.ts', 2, 'LEFT', 2),
    comment(4, 'a.ts', 4, 'RIGHT', 4, 3),
    comment(5, 'b.ts', null, 'RIGHT', 5),
  ]);
  const a = files.get('a.ts')!;
  expect([...a.keys()].sort()).toEqual(['LEFT:2', 'RIGHT:4']);
  const [thread] = a.get('RIGHT:4')!;
  expect(thread.root.id).toBe(1);
  expect(thread.replies.map((item) => item.id)).toEqual([3, 4]);
  expect(files.get('b.ts')!.get('outdated')![0].root.id).toBe(5);
});
