import { shortRef, type Mutation, type Reference, type Snapshot } from './types';

/** Mutations that check out something else. The history is covered while they run. */
export const SWITCHES = ['checkout', 'checkout_remote', 'checkout_detached', 'branch_create'];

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

/** Branches to switch to: local ones, and remote ones without a local copy. */
export function switchableBranches(
  snapshot: Pick<Snapshot, 'defaultBranch' | 'references' | 'remotes'>,
): Reference[] {
  const local = snapshot.references.filter((ref) => ref.name.startsWith('refs/heads/'));
  const names = new Set(local.map((ref) => ref.name.slice('refs/heads/'.length)));
  const remotes = snapshot.references.filter((ref) => {
    if (!ref.name.startsWith('refs/remotes/') || ref.name.endsWith('/HEAD')) return false;
    const remote = snapshot.remotes.find((remote) =>
      ref.name.startsWith(`refs/remotes/${remote}/`),
    );
    return !names.has(remote ? ref.name.slice(`refs/remotes/${remote}/`.length) : '');
  });
  return defaultFirst([...local, ...remotes], snapshot);
}

/** The request that switches to a local or remote branch. */
export const switchRequest = (ref: Reference): Mutation => ({
  action: ref.name.startsWith('refs/remotes/') ? 'checkout_remote' : 'checkout',
  value: ref.name.startsWith('refs/heads/') ? shortRef(ref.name) : ref.name,
});
