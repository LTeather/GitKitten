import { expect, it } from 'vitest';
import { demoCommits, demoSnapshot } from './demo';
import {
  arrivedCommits,
  graphLanes,
  HIGHLIGHT_LIMIT,
  highlightParts,
  indexReferences,
  matchingCommits,
  rewrittenCommits,
  sameDiff,
  sameHistory,
  sameSnapshot,
  stepIndex,
} from './historyIndex';
import { layoutGraph } from './graph';
it('indexes references and literal matches while preserving immutable history on refresh', () => {
  const refs = indexReferences(demoSnapshot.references);
  expect(refs.get(demoCommits[0].oid)).toEqual(
    demoSnapshot.references.filter((ref) => ref.oid === demoCommits[0].oid),
  );
  expect([...matchingCommits(demoCommits, 'LIVE DEPARTURE')]).toEqual([demoCommits[1].oid]);
  expect(matchingCommits(demoCommits, '.*').size).toBe(0);
  expect(sameHistory(demoCommits, structuredClone(demoCommits))).toBe(true);
  expect(sameHistory(demoCommits, [...demoCommits].reverse())).toBe(false);
  expect(graphLanes(layoutGraph(demoCommits))).toBeGreaterThan(1);
});
it('keeps unchanged snapshots and diffs so file events leave unrelated views alone', () => {
  expect(sameSnapshot(null, demoSnapshot)).toBe(false);
  expect(sameSnapshot(demoSnapshot, structuredClone(demoSnapshot))).toBe(true);
  const edited = structuredClone(demoSnapshot);
  edited.files = [
    ...edited.files,
    { path: 'new.txt', originalPath: null, index: '?', worktree: '?' },
  ];
  expect(sameSnapshot(demoSnapshot, edited)).toBe(false);
  const diff = { text: '@@ -1 +1 @@\n-a\n+b\n', binary: false, truncated: false };
  expect(sameDiff(null, diff)).toBe(false);
  expect(sameDiff(diff, { ...diff })).toBe(true);
  expect(sameDiff(diff, { ...diff, text: '@@ -1 +1 @@\n-a\n+c\n' })).toBe(false);
});
it('tells commits that arrived from older history being loaded', () => {
  const [first, second, third, fourth] = demoCommits;
  expect([...arrivedCommits([second, third], [first, second, third])]).toEqual([first.oid]);
  // A fetched branch can land between commits already shown.
  expect([...arrivedCommits([first, third], [first, second, third])]).toEqual([second.oid]);
  expect(arrivedCommits([first, second], [first, second, third, fourth]).size).toBe(0);
  // Undoing a commit in a full list brings in an older one at the end.
  expect(arrivedCommits([first, second, third], [second, third, fourth]).size).toBe(0);
  expect([...arrivedCommits([], [first])]).toEqual([first.oid]);
});
it('tells rewritten commits from new ones', () => {
  const [first, second, third] = demoCommits;
  const rewritten = (before: typeof demoCommits, after: typeof demoCommits) => [
    ...rewrittenCommits(before, after, arrivedCommits(before, after)),
  ];
  // A new commit on top replaces nothing.
  expect(rewritten([second, third], [first, second, third])).toEqual([]);
  // Amending takes the place of the last commit, even with another message.
  const amended = { ...first, oid: 'a'.repeat(40), subject: 'Reworded' };
  expect(rewritten([first, second, third], [amended, second, third])).toEqual([amended.oid]);
  // Rebasing keeps each commit's author and time, wherever it lands.
  const rebased = { ...second, oid: 'b'.repeat(40), parents: [first.oid] };
  expect(rewritten([second, third], [rebased, first, third])).toEqual([rebased.oid]);
});

it('marks each literal, case-insensitive match of the search in a subject', () => {
  const marked = (text: string, query: string) =>
    highlightParts(text, query)
      .map((part) => (part.match ? `[${part.text}]` : part.text))
      .join('');
  expect(marked('Add the Board, then board.', 'board')).toBe('Add the [Board], then [board].');
  expect(marked('a.b*c', '.b*')).toBe('a[.b*]c');
  expect(marked('Nothing here', 'xyz')).toBe('Nothing here');
  expect(marked('Anything', '')).toBe('Anything');
  expect(highlightParts('', 'x')).toEqual([{ text: '', match: false }]);
  const many = highlightParts('a'.repeat(100), 'a');
  expect(many.filter((part) => part.match)).toHaveLength(HIGHLIGHT_LIMIT);
  expect(many.map((part) => part.text).join('')).toBe('a'.repeat(100));
});

it('steps to the next or previous match, going round at the ends', () => {
  expect(stepIndex([2, 5, 9], -1, 1)).toBe(2);
  expect(stepIndex([2, 5, 9], 5, 1)).toBe(9);
  expect(stepIndex([2, 5, 9], 9, 1)).toBe(2);
  expect(stepIndex([2, 5, 9], 5, -1)).toBe(2);
  expect(stepIndex([2, 5, 9], 2, -1)).toBe(9);
  expect(stepIndex([2, 5, 9], 7, -1)).toBe(5);
  expect(stepIndex([], 3, 1)).toBe(-1);
});
