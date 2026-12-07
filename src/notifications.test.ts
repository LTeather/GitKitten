import { describe, expect, it } from 'vitest';
import { mutationProgress, mutationSuccess } from './notifications';

describe('mutationProgress', () => {
  it('names what is happening and where', () => {
    const merge = { action: 'merge', value: 'refs/heads/feature/x' };
    expect(mutationProgress(merge, 'main')).toBe('Merging feature/x into main…');
    expect(mutationProgress({ ...merge, action: 'rebase' }, 'main')).toBe(
      'Rebasing main onto feature/x…',
    );
    expect(mutationProgress({ action: 'revert', value: 'a'.repeat(40) }, 'main')).toBe(
      'Reverting aaaaaaa…',
    );
    expect(mutationProgress({ action: 'lfs_track' }, 'main')).toBe('Working…');
  });
});

describe('mutationSuccess', () => {
  it('describes user-facing actions', () => {
    expect(mutationSuccess({ action: 'branch_create', value: 'feature/x' })).toBe(
      'Created branch feature/x.',
    );
    expect(mutationSuccess({ action: 'discard', paths: ['a.ts'] })).toBe(
      'Discarded changes in 1 file.',
    );
    expect(mutationSuccess({ action: 'conflict_take', paths: ['a', 'b'] })).toBe(
      'Resolved 2 files.',
    );
    expect(mutationSuccess({ action: 'cherry_pick', value: 'a'.repeat(40) })).toBe(
      'Cherry-picked aaaaaaa.',
    );
  });

  it('stays quiet for routine actions', () => {
    expect(mutationSuccess({ action: 'stage', paths: ['a'] })).toBeNull();
    expect(mutationSuccess({ action: 'mergetool', paths: ['a'] })).toBeNull();
  });
});
