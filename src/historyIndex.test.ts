import { expect, it } from 'vitest';
import { demoCommits, demoSnapshot } from './demo';
import {
  graphLanes,
  indexReferences,
  matchingCommits,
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
