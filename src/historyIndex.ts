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
/**
 * Arrived commits that replace one that has gone, as amending, rebasing or rewording
 * does: one with the same author and date, or one in the place of a commit no longer
 * shown.
 */
export function rewrittenCommits(
  before: Commit[],
  after: Commit[],
  arrived: ReadonlySet<string>,
): ReadonlySet<string> {
  if (!arrived.size) return arrived;
  const kept = new Set(after.map((commit) => commit.oid));
  const gone = before.filter((commit) => !kept.has(commit.oid));
  if (!gone.length) return new Set();
  const identity = (commit: Commit) => `${commit.author}\0${commit.email}\0${commit.date}`;
  const goneIdentities = new Set(gone.map(identity));
  return new Set(
    after
      .filter(
        (commit, index) =>
          arrived.has(commit.oid) &&
          (goneIdentities.has(identity(commit)) ||
            (index < before.length && !kept.has(before[index].oid))),
      )
      .map((commit) => commit.oid),
  );
}
/** Compares plain JSON from the backend in place, stopping at the first difference. */
function sameJson(before: unknown, after: unknown): boolean {
  if (before === after) return true;
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return false;
  const keys = Object.keys(before);
  return (
    Array.isArray(before) === Array.isArray(after) &&
    keys.length === Object.keys(after).length &&
    keys.every(
      (key) =>
        key in after &&
        sameJson((before as Record<string, unknown>)[key], (after as Record<string, unknown>)[key]),
    )
  );
}
export function sameSnapshot(before: Snapshot | null, after: Snapshot) {
  return !!before && sameJson(before, after);
}
export function sameDiff(before: Diff | null, after: Diff) {
  return !!before && sameJson(before, after);
}
