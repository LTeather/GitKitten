import { expect, it } from 'vitest';
import { compareMergeLines } from './mergeDiff';
import { correspondingLine, rangeStarts } from './mergeNavigation';
it('maps aligned scroll positions through insertions and deletions', () => {
  const diff = compareMergeLines('a\nb\nc\nd\n', 'insert\na\nb\nd\n');
  expect(correspondingLine(diff, 1.5)).toBe(2.5);
  expect(correspondingLine(diff, 3.5)).toBe(3.5);
  expect(correspondingLine(diff, 2.5, true)).toBe(1.5);
  expect(rangeStarts({ 1: 'modified', 2: 'modified', 7: 'conflict', 9: 'added' })).toEqual([
    1, 7, 9,
  ]);
});
