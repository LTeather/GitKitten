import { expect, it } from 'vitest';
import { demoSnapshot } from './demo';
import { syncAction } from './sync';

it('chooses sync actions from upstream and ahead/behind state', () => {
  expect(syncAction({ ...demoSnapshot, ahead: 0, behind: 0 }).action).toBe('fetch');
  expect(syncAction({ ...demoSnapshot, ahead: 3, behind: 0 })).toMatchObject({
    action: 'push',
    count: 3,
    remote: 'origin',
  });
  expect(syncAction({ ...demoSnapshot, ahead: 0, behind: 2 })).toMatchObject({
    action: 'pull',
    count: 2,
  });
  expect(syncAction({ ...demoSnapshot, ahead: 1, behind: 2 }).detail).toBe('2 behind · 1 ahead');
  expect(syncAction({ ...demoSnapshot, upstream: null }).action).toBe('publish');
  expect(syncAction({ ...demoSnapshot, remotes: [] }).action).toBe('none');
  expect(syncAction({ ...demoSnapshot, references: [], upstream: null }).detail).toContain(
    'first commit',
  );
  expect(syncAction({ ...demoSnapshot, branch: 'Detached HEAD' }).action).toBe('none');
});
