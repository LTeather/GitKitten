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
    expect(rows[0].edges).toEqual([
      { kind: 'out', from: 0, to: 0, color: 0 },
      { kind: 'out', from: 0, to: 1, color: 1 },
    ]);
    // The merged branch keeps its own lane down to the fork point, then joins it.
    expect(rows[2].edges).toContainEqual({ kind: 'out', from: 1, to: 1, color: 1 });
    expect(rows[3].edges).toContainEqual({ kind: 'in', from: 1, to: 0, color: 1 });
    expect(rows[3].after).toEqual([]);
  });
  it('narrows again once a branch has joined', () => {
    const rows = layoutGraph([
      commit('feature', ['base']),
      commit('main', ['base']),
      commit('base', ['root']),
      commit('root'),
    ]);
    expect(rows.map((row) => row.lane)).toEqual([0, 1, 0, 0]);
    expect(rows[2].edges.filter((edge) => edge.kind === 'in')).toHaveLength(2);
    expect(rows[2].after).toEqual(['root']);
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
