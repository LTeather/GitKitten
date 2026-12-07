import type { Commit, Diff, Reference, Snapshot } from './types';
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
/**
 * Commits a refresh added to the same view of history. Anything after the last commit
 * already shown is older history being loaded, not something new.
 */
export function arrivedCommits(before: Commit[], after: Commit[]): ReadonlySet<string> {
  const known = new Set(before.map((commit) => commit.oid));
  let end = after.length;
  if (known.size) while (end && !known.has(after[end - 1].oid)) end--;
  return new Set(
    after
      .slice(0, end)
      .filter((commit) => !known.has(commit.oid))
      .map((commit) => commit.oid),
  );
}
/** Snapshots are plain JSON from the backend, so structural equality is exact. */
export function sameSnapshot(before: Snapshot | null, after: Snapshot) {
  return !!before && JSON.stringify(before) === JSON.stringify(after);
}
/** Diffs are plain JSON from the backend, so structural equality is exact. */
export function sameDiff(before: Diff | null, after: Diff) {
  return !!before && JSON.stringify(before) === JSON.stringify(after);
}
