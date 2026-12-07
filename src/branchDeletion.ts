import type { Commit, Reference, Snapshot } from './types';

export interface RemoteCopy {
  /** The remote-tracking ref, such as refs/remotes/origin/topic. */
  ref: Reference;
  remote: string;
}

/**
 * The branch of the same name on a remote, which can be deleted along with a
 * local one. Never the default branch, nor while a merge or rebase is unfinished.
 */
export function remoteCopy(branch: string, snapshot: Snapshot): RemoteCopy | undefined {
  if (snapshot.operation || branch === (snapshot.defaultBranch ?? 'main')) return undefined;
  const remotes = [...snapshot.remotes].sort(
    (a, b) => Number(b === 'origin') - Number(a === 'origin'),
  );
  for (const remote of remotes) {
    const ref = snapshot.references.find(
      (item) => item.name === `refs/remotes/${remote}/${branch}`,
    );
    if (ref) return { ref, remote };
  }
  return undefined;
}

/** Branches likely to still hold a branch's commits once it is deleted. */
export function keepingRefs(branch: string, snapshot: Snapshot): string[] {
  const base = snapshot.defaultBranch ?? 'main';
  const names = new Set([
    `refs/heads/${base}`,
    ...snapshot.remotes.flatMap((remote) => [
      `refs/remotes/${remote}/${base}`,
      `refs/remotes/${remote}/${branch}`,
    ]),
  ]);
  return snapshot.references
    .filter((ref) => ref.name !== `refs/heads/${branch}` && (ref.current || names.has(ref.name)))
    .map((ref) => ref.name);
}

/** How many commits none of the compared branches has, given what each one lacks. */
export function commitsOnlyHere(missing: Pick<Commit, 'oid'>[][]): number {
  if (!missing.length) return 0;
  const [first, ...rest] = missing.map((commits) => new Set(commits.map((commit) => commit.oid)));
  return [...first].filter((oid) => rest.every((commits) => commits.has(oid))).length;
}
