import type { Reference, Snapshot } from './types';

/**
 * The repository's default branch: the one a remote's HEAD names, otherwise
 * `main` or `master` when such a local branch exists.
 */
export function defaultBranch(snapshot: Pick<Snapshot, 'defaultBranch' | 'references'>) {
  if (snapshot.defaultBranch) return snapshot.defaultBranch;
  const local = new Set(
    snapshot.references
      .filter((ref) => ref.name.startsWith('refs/heads/'))
      .map((ref) => ref.name.slice('refs/heads/'.length)),
  );
  return ['main', 'master'].find((name) => local.has(name)) ?? null;
}

/**
 * `refs` with the default branch first: the local branch and each remote's copy
 * of it. Everything else keeps its order.
 */
export function defaultFirst(
  refs: Reference[],
  snapshot: Pick<Snapshot, 'defaultBranch' | 'references' | 'remotes'>,
): Reference[] {
  const name = defaultBranch(snapshot);
  if (!name) return refs;
  const names = new Set([
    `refs/heads/${name}`,
    ...snapshot.remotes.map((remote) => `refs/remotes/${remote}/${name}`),
  ]);
  return [
    ...refs.filter((ref) => names.has(ref.name)),
    ...refs.filter((ref) => !names.has(ref.name)),
  ];
}
