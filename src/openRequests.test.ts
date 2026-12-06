import { expect, it } from 'vitest';
import { branchSwitch } from './openRequests';
import { demoSnapshot } from './demo';

it('finds how to switch to a linked branch', () => {
  const ref = (name: string) => ({ ...demoSnapshot.references[0], name });
  const snapshot = {
    branch: 'main',
    remotes: ['origin'],
    references: ['refs/heads/main', 'refs/heads/mine', 'refs/remotes/origin/feature/board'].map(
      ref,
    ),
  };
  expect(branchSwitch(snapshot, 'main')).toBeNull();
  expect(branchSwitch(snapshot, 'mine')).toEqual({ action: 'checkout', value: 'mine' });
  expect(branchSwitch(snapshot, 'feature/board')).toEqual({
    action: 'checkout_remote',
    value: 'refs/remotes/origin/feature/board',
  });
  expect(branchSwitch(snapshot, 'missing')).toBeUndefined();
});
