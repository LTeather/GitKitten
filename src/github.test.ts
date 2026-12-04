import { expect, it } from 'vitest';
import { mergeBlocker, mergeMethods, type PullRequest } from './github';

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
