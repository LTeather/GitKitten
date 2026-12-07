import { describe, expect, it } from 'vitest';
import { bandAt, laneBands, layoutGraph, lineColors } from './graph';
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
  it('gives branches that reuse a lane their own colours', () => {
    // Each merge brings in a short branch that ends before the next one starts.
    const commits = Array.from({ length: 4 }, (_, i) => [
      commit(`m${i}`, [`a${i}`, `b${i}`]),
      commit(`b${i}`, [`a${i}`]),
      commit(`a${i}`, [`m${i + 1}`]),
    ]).flat();
    const rows = layoutGraph(commits);
    const branches = rows.filter((row) => row.lane === 1);
    expect(branches.map((row) => row.color)).toEqual([1, 2, 3, 4]);
    expect(rows.filter((row) => row.lane === 0).every((row) => row.color === 0)).toBe(true);
    // A line keeps its colour from the merge down to where it joins.
    expect(rows[3].edges).toContainEqual({ kind: 'out', from: 0, to: 1, color: 2 });
    expect(rows[5].edges).toContainEqual({ kind: 'in', from: 1, to: 0, color: 2 });
    expect(layoutGraph(commits.slice(0, 5))).toEqual(rows.slice(0, 5));
  });
  it('finds the line behind each row of a lane and where it ends', () => {
    const rows = layoutGraph([
      commit('top', ['m']),
      commit('m', ['a', 'b']),
      commit('b', ['a']),
      commit('a', ['gap']),
      commit('gap', ['n']),
      commit('n', ['c', 'd']),
      commit('d', ['c']),
      commit('c', ['end']),
      commit('end'),
    ]);
    const [first, second] = laneBands(rows);
    expect(first).toEqual([{ start: 0, end: 8, color: 0 }]);
    const lane = rows.map((_, row) => bandAt(second, row));
    expect(lane.map((band) => band.color)).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 2]);
    expect(lane.map((band) => band.end)).toEqual([3, 3, 3, 3, 3, 7, 7, 7, 7]);
  });
  it('keeps lines side by side distinct until the colours run out', () => {
    const tips = Array.from({ length: lineColors.length * 2 }, (_, i) => commit(`t${i}`, ['root']));
    const colors = layoutGraph(tips).map((row) => row.color);
    expect(new Set(colors.slice(0, lineColors.length)).size).toBe(lineColors.length);
    // Further lines repeat the palette, leaving the accent to the first lane.
    expect(colors.slice(lineColors.length, lineColors.length + 3)).toEqual([1, 2, 3]);
    expect(colors.slice(1)).not.toContain(0);
    expect(colors.every((color) => lineColors[color])).toBe(true);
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
