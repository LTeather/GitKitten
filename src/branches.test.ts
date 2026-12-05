import { expect, it } from 'vitest';
import { defaultBranch, defaultFirst } from './branches';
import type { Reference } from './types';

const ref = (name: string): Reference => ({ name, oid: 'a'.repeat(40), current: false });
const refs = [
  'refs/heads/feature/flight-board',
  'refs/heads/fix/passenger-routing',
  'refs/heads/trunk',
  'refs/remotes/origin/feature/flight-board',
  'refs/remotes/origin/trunk',
  'refs/remotes/upstream/trunk',
].map(ref);
const names = (list: Reference[]) => list.map((item) => item.name);

it('puts the branch the remote names first, locally and on every remote', () => {
  const snapshot = { defaultBranch: 'trunk', references: refs, remotes: ['origin', 'upstream'] };
  expect(names(defaultFirst(refs, snapshot))).toEqual([
    'refs/heads/trunk',
    'refs/remotes/origin/trunk',
    'refs/remotes/upstream/trunk',
    'refs/heads/feature/flight-board',
    'refs/heads/fix/passenger-routing',
    'refs/remotes/origin/feature/flight-board',
  ]);
});

it('falls back to main, then master, and otherwise keeps the order', () => {
  const withMaster = [...refs, ref('refs/heads/master')];
  expect(defaultBranch({ defaultBranch: null, references: withMaster })).toBe('master');
  const withBoth = [...withMaster, ref('refs/heads/main')];
  expect(defaultBranch({ defaultBranch: null, references: withBoth })).toBe('main');
  const none = { defaultBranch: null, references: refs, remotes: ['origin'] };
  expect(defaultFirst(refs, none)).toBe(refs);
});
