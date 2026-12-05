import { expect, it } from 'vitest';
import { demoCommits, demoSnapshot } from './demo';
import { graphLanes, indexReferences, matchingCommits, sameHistory } from './historyIndex';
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
