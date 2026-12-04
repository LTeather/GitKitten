import { describe, expect, it } from 'vitest';
import { layoutGraph } from './graph';
import type { Commit } from './types';

const commit = (oid: string, parents: string[] = []): Commit => ({
  oid,
  parents,
  author: 'Cat',
  email: '',
  date: '',
  subject: oid,
});

describe('commit graph', () => {
  it('keeps a linear history in one lane', () => {
    expect(
      layoutGraph([commit('a', ['b']), commit('b', ['c']), commit('c')]).map((r) => r.lane),
    ).toEqual([0, 0, 0]);
  });
  it('joins both sides of a merge at their shared ancestor', () => {
    const rows = layoutGraph([
      commit('m', ['a', 'b']),
      commit('a', ['c']),
      commit('b', ['c']),
      commit('c'),
    ]);
    expect(rows[0].edges).toHaveLength(2);
    expect(rows[2].edges.some((edge) => edge.from === 1 && edge.to === 0)).toBe(true);
    expect(rows[3].after.every((lane) => lane === null)).toBe(true);
  });
  it('preserves geometry when another history page is appended', () => {
    const commits = [
      commit('m', ['a', 'b', 'c']),
      commit('a', ['d']),
      commit('b', ['d']),
      commit('c'),
      commit('d'),
      commit('orphan'),
    ];
    expect(layoutGraph(commits).slice(0, 3)).toEqual(layoutGraph(commits.slice(0, 3)));
    expect(layoutGraph(commits)[0].after.filter(Boolean)).toHaveLength(3);
  });
});
