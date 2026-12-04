import { describe, expect, it } from 'vitest';
import { mutationSuccess } from './notifications';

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
