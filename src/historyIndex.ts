import type { Commit, Reference } from './types';
import type { GraphRow } from './graph';

export function indexReferences(references: Reference[]) {
  const index = new Map<string, Reference[]>();
  for (const ref of references) {
    const list = index.get(ref.oid);
    if (list) list.push(ref);
    else index.set(ref.oid, [ref]);
  }
  return index;
}
export function matchingCommits(commits: Commit[], query: string) {
  const needle = query.toLowerCase();
  return new Set(
    needle
      ? commits
          .filter((commit) =>
            `${commit.subject} ${commit.author} ${commit.oid}`.toLowerCase().includes(needle),
          )
          .map((commit) => commit.oid)
      : [],
  );
}
export function graphLanes(rows: GraphRow[]) {
  return rows.reduce(
    (max, row) => Math.max(max, row.before.length, row.after.length, row.lane + 1),
    1,
  );
}
/** Commit IDs bind their immutable message, author, dates and parents. */
export function sameHistory(before: Commit[], after: Commit[]) {
  return (
    before.length === after.length &&
    before.every((commit, index) => commit.oid === after[index].oid)
  );
}
