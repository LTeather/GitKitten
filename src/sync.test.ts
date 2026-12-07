import { expect, it } from 'vitest';
import { demoSnapshot } from './demo';
import { countsLabel, syncAction } from './sync';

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
  expect(syncAction({ ...demoSnapshot, remotes: [] })).toMatchObject({
    action: 'publish_repo',
    title: 'Publish repository',
  });
  expect(syncAction({ ...demoSnapshot, remotes: [], references: [] }).action).toBe('none');
  expect(syncAction({ ...demoSnapshot, references: [], upstream: null }).detail).toContain(
    'first commit',
  );
  expect(syncAction({ ...demoSnapshot, branch: 'Detached HEAD' }).action).toBe('none');
  expect(syncAction({ ...demoSnapshot, ahead: 0, behind: 0 }, '', 1)).toMatchObject({
    action: 'push',
    detail: '1 tag to push',
  });
  expect(syncAction({ ...demoSnapshot, ahead: 2, behind: 0 }, '', 3).detail).toBe(
    '2 commits and 3 tags to push',
  );
  // Incoming commits come first: pull, then push.
  expect(syncAction({ ...demoSnapshot, ahead: 0, behind: 1 }, '', 1).action).toBe('pull');
});

it('describes commits to pull and push for the count badges', () => {
  expect(countsLabel(0, 0)).toBe('');
  expect(countsLabel(0, 1)).toBe('1 commit to pull');
  expect(countsLabel(2, 3)).toBe('3 commits to pull, 2 commits to push');
  expect(countsLabel(0, 0, 1)).toBe('1 tag to push');
  expect(countsLabel(1, 2, 2)).toBe('2 commits to pull, 1 commit and 2 tags to push');
});
