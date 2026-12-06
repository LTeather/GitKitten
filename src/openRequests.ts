// Folders and links GitKitten was asked to open from outside the app.
import { api } from './api';
import type { Mutation, Snapshot } from './types';

export type OpenRequest =
  | { kind: 'folder'; path: string }
  | {
      kind: 'repository';
      owner: string;
      repo: string;
      url: string;
      branch: string | null;
      pull: number | null;
    }
  | { kind: 'invalid'; message: string };

/** The first of `projects` that is a clone of a GitHub repository. */
export async function findClone(projects: string[], owner: string, repo: string) {
  const wanted = `${owner}/${repo}`.toLowerCase();
  for (const path of projects) {
    // A moved or deleted folder is not the one.
    const remote = await api.githubRemote(path).catch(() => null);
    if (remote && `${remote.owner}/${remote.repo}`.toLowerCase() === wanted) return path;
  }
  return null;
}

/** How to switch to a linked branch: null when it is current, undefined when unknown. */
export function branchSwitch(
  snapshot: Pick<Snapshot, 'branch' | 'references' | 'remotes'>,
  branch: string,
): Mutation | null | undefined {
  if (snapshot.branch === branch) return null;
  const has = (name: string) => snapshot.references.some((ref) => ref.name === name);
  if (has(`refs/heads/${branch}`)) return { action: 'checkout', value: branch };
  const remote = snapshot.remotes.find((name) => has(`refs/remotes/${name}/${branch}`));
  return remote === undefined
    ? undefined
    : { action: 'checkout_remote', value: `refs/remotes/${remote}/${branch}` };
}
