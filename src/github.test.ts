import { describe, expect, it } from 'vitest';
import {
  accountLogin,
  branchPlaces,
  checkRuns,
  commentThreads,
  conversation,
  mergeBlocker,
  mergeMethods,
  mergedBranches,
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
  // Reviews and comments are numbered separately, so changes need to know which it is.
  expect(items.map((item) => [item.subject, item.id])).toEqual([
    ['issue_comment', 1],
    ['review', 1],
    ['review', 3],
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
  expect(mergeBlocker(pr({ mergeable_state: 'behind' }))).toMatch(/updated/);
});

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
it('groups review comments into threads by file and line', () => {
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

it('keeps replies together when the first comment was deleted', () => {
  const threads = commentThreads([
    comment(2, 'a.ts', 4, 'RIGHT', 2, 1),
    comment(3, 'a.ts', 4, 'RIGHT', 3, 1),
  ])
    .get('a.ts')!
    .get('RIGHT:4')!;
  expect(threads).toHaveLength(1);
  expect([threads[0].root.id, ...threads[0].replies.map((item) => item.id)]).toEqual([2, 3]);
});

it('finds the workflow runs behind checks, and which can start again', () => {
  const url = (run: number, job: number) =>
    `https://github.com/cat/kitten/actions/runs/${run}/job/${job}`;
  expect(
    checkRuns([
      { name: 'build', state: 'success', url: url(17_000_000_000, 1) },
      { name: 'test', state: 'failure', url: url(17_000_000_000, 2) },
      { name: 'deploy', state: 'pending', url: url(8, 3) },
      { name: 'other service', state: 'failure', url: 'https://ci.example.com/1' },
      { name: 'no link', state: 'success', url: null },
    ]),
  ).toEqual([
    { id: 17_000_000_000, running: false, failed: true },
    { id: 8, running: true, failed: false },
  ]);
});

describe('branches left by a merged pull request', () => {
  const sha = 'a'.repeat(40);
  const remote = { owner: 'Kitten', repo: 'cat', remote: 'origin' };
  const pull = (head: object = {}) =>
    ({
      number: 7,
      base: { ref: 'main' },
      head: { ref: 'topic', sha, repo: { full_name: 'kitten/cat' }, ...head },
    }) as PullRequest;
  const refs = (...names: string[]) => ({
    defaultBranch: 'main',
    references: names.map((name) => ({ name, oid: sha, current: false })) as never,
  });

  it('finds its local, review and remote branches', () => {
    const all = refs(
      'refs/heads/topic',
      'refs/heads/pr/7',
      'refs/heads/main',
      'refs/remotes/origin/topic',
      'refs/remotes/other/topic',
    );
    expect(mergedBranches(pull(), all, remote)).toEqual([
      'refs/heads/topic',
      'refs/heads/pr/7',
      'refs/remotes/origin/topic',
    ]);
    // A fork's branch is not the one of the same name here on GitHub.
    for (const repo of [null, { full_name: 'tabby/cat' }])
      expect(mergedBranches(pull({ repo }), all, remote)).not.toContain(
        'refs/remotes/origin/topic',
      );
  });
  it('leaves moved and long-lived branches alone', () => {
    expect(mergedBranches(pull({ sha: 'b'.repeat(40) }), refs('refs/heads/topic'), remote)).toEqual(
      [],
    );
    expect(
      mergedBranches(
        pull({ ref: 'main' }),
        refs('refs/heads/main', 'refs/remotes/origin/main'),
        remote,
      ),
    ).toEqual([]);
  });
  it('says where they are', () => {
    expect(branchPlaces(['refs/heads/a/b', 'refs/remotes/origin/a/b'])).toBe(
      'a/b here and on GitHub',
    );
    expect(branchPlaces(['refs/heads/pr/7', 'refs/remotes/origin/a/b'])).toBe(
      'pr/7 here, and a/b on GitHub',
    );
    expect(branchPlaces(['refs/heads/a', 'refs/heads/pr/7'])).toBe('a and pr/7 here');
  });
});

it('recognises an author without asking GitHub', () => {
  const own = { login: 'cat', avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4' };
  const enterprise = {
    owner: 'a',
    repo: 'b',
    remote: 'origin',
    webUrl: 'https://git.example.com/a/b',
  };
  const picture = 'https://avatars.githubusercontent.com/u/1?s=64&v=4';
  expect(accountLogin('7+ada-l@users.noreply.github.com', null, own, null)).toBe('ada-l');
  expect(accountLogin('7+ada-l@users.noreply.github.com', null, own, enterprise)).toBeNull();
  expect(accountLogin('ada@users.noreply.git.example.com', null, own, enterprise)).toBe('ada');
  expect(accountLogin('me@example.com', picture, own, null)).toBe('cat');
  expect(accountLogin('me@example.com', null, { login: 'cat', avatarUrl: null }, null)).toBeNull();
});
