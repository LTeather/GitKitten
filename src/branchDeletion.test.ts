import { expect, it } from 'vitest';
import { commitsOnlyHere, keepingRefs, remoteCopy } from './branchDeletion';
import { demoSnapshot } from './demo';
import type { Snapshot } from './types';

const ref = (name: string, current = false) => ({ name, oid: 'a'.repeat(40), current });
const snapshot: Snapshot = {
  ...demoSnapshot,
  defaultBranch: 'main',
  operation: null,
  remotes: ['fork', 'origin'],
  references: [
    ref('refs/heads/main'),
    ref('refs/heads/work', true),
    ref('refs/heads/topic'),
    ref('refs/remotes/fork/topic'),
    ref('refs/remotes/origin/main'),
    ref('refs/remotes/origin/topic'),
    ref('refs/remotes/origin/other'),
  ],
};

it('offers the same branch on a remote, origin first, but never the default branch', () => {
  expect(remoteCopy('topic', snapshot)).toMatchObject({
    remote: 'origin',
    ref: { name: 'refs/remotes/origin/topic' },
  });
  expect(remoteCopy('main', snapshot)).toBeUndefined();
  expect(remoteCopy('local-only', snapshot)).toBeUndefined();
  expect(remoteCopy('topic', { ...snapshot, operation: 'merge' })).toBeUndefined();
});

it('looks for commits on the current, default and remote branches', () => {
  expect(keepingRefs('topic', snapshot)).toEqual([
    'refs/heads/main',
    'refs/heads/work',
    'refs/remotes/fork/topic',
    'refs/remotes/origin/main',
    'refs/remotes/origin/topic',
  ]);
});

it('counts only commits that every other branch lacks', () => {
  const [a, b] = [{ oid: 'a' }, { oid: 'b' }];
  expect(commitsOnlyHere([])).toBe(0);
  expect(commitsOnlyHere([[a, b], [b]])).toBe(1);
  expect(commitsOnlyHere([[a, b], []])).toBe(0);
});
