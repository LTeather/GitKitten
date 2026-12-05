import { expect, it } from 'vitest';
import { compareMergeLines, threeWayMarks, unresolvedLineMarks } from './mergeDiff';

it('maps insertions and removals without shifting later unchanged line numbers', () => {
  const diff = compareMergeLines('a\nb\nc\nd\n', 'a\nnew\nb\nc\n');
  expect(diff.base).toEqual({ 3: 'removed' });
  expect(diff.next).toEqual({ 1: 'added' });
  expect([diff.additions, diff.deletions]).toEqual([1, 1]);
  expect(compareMergeLines('a\n', 'a').next).toEqual({ 0: 'modified' });
});
it('distinguishes overlapping edits from identical or independent changes', () => {
  const base = 'a\nb\nc\n';
  const conflict = threeWayMarks(base, 'a\nours\nc\n', 'a\ntheirs\nc\n');
  expect(conflict.base).toEqual({ 1: 'conflict' });
  expect(conflict.current?.next).toEqual({ 1: 'conflict' });
  expect(conflict.incoming?.next).toEqual({ 1: 'conflict' });
  expect(threeWayMarks(base, 'a\nsame\nc\n', 'a\nsame\nc\n').current?.next).toEqual({
    1: 'modified',
  });
  expect(threeWayMarks(base, 'new a\nb\nc\n', 'a\nb\nnew c\n').base).toEqual({
    0: 'removed',
    2: 'removed',
  });
  expect(threeWayMarks('a\n', 'a\nx\n', 'a\ny\n').current?.next).toEqual({ 1: 'conflict' });
  expect(threeWayMarks(null, 'a\n', 'b\n').current).toBeNull();
});
it('bounds large comparisons and highlights unresolved result blocks', () => {
  const before = 'prefix\n' + 'old\n'.repeat(1100) + 'suffix\n';
  const after = 'prefix\n' + 'new\n'.repeat(1100) + 'suffix\n';
  const diff = compareMergeLines(before, after);
  expect(diff.coarse).toBe(true);
  expect(diff.next[0]).toBeUndefined();
  expect(diff.next[1101]).toBeUndefined();
  expect(unresolvedLineMarks('ok\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> feature\nend\n')).toEqual({
    1: 'conflict',
    2: 'conflict',
    3: 'conflict',
    4: 'conflict',
    5: 'conflict',
  });
  expect(unresolvedLineMarks('<<<<<<< HEAD\na\n')).toEqual({ 0: 'conflict', 1: 'conflict' });
});

it('keeps edit ranges exact with repeated lines, empty files and pure deletions', () => {
  const samples = ['', 'a\n', 'a', 'a\na\nb\n', 'b\na\nb\na\n', 'a\n\nb\n'];
  for (const before of samples)
    for (const after of samples) {
      const diff = compareMergeLines(before, after);
      const lines = before.match(/[^\n]*\n|[^\n]+$/g) ?? [];
      let cursor = 0,
        rebuilt = '';
      for (const edit of diff.edits) {
        expect(edit.from).toBeGreaterThanOrEqual(cursor);
        rebuilt += lines.slice(cursor, edit.from).join('') + edit.text;
        cursor = edit.to;
      }
      expect(rebuilt + lines.slice(cursor).join('')).toBe(after);
    }
  const narrow = compareMergeLines('old\n'.repeat(10000), 'new\n');
  expect(narrow.coarse).toBe(false);
  expect([narrow.additions, narrow.deletions]).toEqual([1, 10000]);
});
