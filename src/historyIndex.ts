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
/** Highlights in one line of text at most; the rest of it stays plain. */
export const HIGHLIGHT_LIMIT = 20;
/**
 * Text split around each case-insensitive, literal occurrence of `query`, as
 * the history search matches it, so the matched parts can be marked.
 */
export function highlightParts(text: string, query: string) {
  const parts: { text: string; match: boolean }[] = [];
  const needle = query.toLowerCase();
  const haystack = text.toLowerCase();
  let from = 0;
  let marked = 0;
  // Lower-casing can change a string's length; then the plain text is safer.
  let found = needle && haystack.length === text.length ? haystack.indexOf(needle) : -1;
  while (found >= 0 && marked < HIGHLIGHT_LIMIT) {
    if (found > from) parts.push({ text: text.slice(from, found), match: false });
    parts.push({ text: text.slice(found, found + needle.length), match: true });
    marked++;
    from = found + needle.length;
    found = haystack.indexOf(needle, from);
  }
  if (from < text.length || !parts.length) parts.push({ text: text.slice(from), match: false });
  return parts;
}
/**
 * The index of the next item to visit after `current` (or before it, with
 * `by` -1) among sorted `indexes`, going round at either end.
 */
export function stepIndex(indexes: number[], current: number, by: 1 | -1) {
  if (!indexes.length) return -1;
  if (by > 0) return indexes.find((index) => index > current) ?? indexes[0];
  for (let at = indexes.length - 1; at >= 0; at--) if (indexes[at] < current) return indexes[at];
  return indexes[indexes.length - 1];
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
