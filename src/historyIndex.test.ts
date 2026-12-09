import { expect, it } from 'vitest';
import { demoCommits, demoSnapshot } from './demo';
import {
  arrivedCommits,
  graphLanes,
  indexReferences,
  matchingCommits,
  rewrittenCommits,
  sameDiff,
  sameHistory,
  sameSnapshot,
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
