import { useEffect, useState } from 'react';
import { api } from '../api';
import { headBranch } from '../components/PullRequestCreate';
import type { GitHubRemote, PullRequest } from '../github';
import type { Snapshot } from '../types';

/** How often GitHub is asked whether the branch has a pull request now. */
const INTERVAL = 300_000;

export interface BranchPull {
  pr: PullRequest;
  remote: GitHubRemote;
  /** The commit whose checks count. */
  sha: string | undefined;
}

/**
 * The open pull request of the current branch, or of the one checked out for review.
 * Another `version` asks again.
 */
export function useBranchPull(snapshot: Snapshot, version: number): BranchPull | null {
  const { root, branch, upstream } = snapshot;
  // Pushing or fetching moves it, which may have opened or updated a pull request.
  const tip = upstream
    ? snapshot.references.find((ref) => ref.name === `refs/remotes/${upstream}`)?.oid
    : undefined;
  const branchKey = JSON.stringify([root, branch, upstream, snapshot.remoteUrls]);
  const [found, setFound] = useState<{ key: string; pull: BranchPull | null } | null>(null);
  useEffect(() => {
    let current = true;
    const check = async () => {
      const remote = await api.githubRemote(root);
      if (!remote) return null;
      // The name GitKitten gives a pull request it checks out.
      const number = Number(/^pr\/(\d+)$/.exec(branch)?.[1]);
      const head = headBranch(snapshot, remote);
      const pr = number
        ? await api.github<PullRequest>('pull', 1, remote.owner, remote.repo, number)
        : head
          ? await api.githubBranchPull(remote.owner, remote.repo, head)
          : null;
      if (!pr || pr.state === 'closed') return null;
      // GitHub may still name the previous commit right after a push.
      return { pr, remote, sha: (!number && tip) || pr.head.sha };
    };
    const update = () =>
      void check()
        .then((pull) => current && setFound({ key: branchKey, pull }))
        // Offline or without access, what is already known stays.
        .catch(() => undefined);
    update();
    const timer = setInterval(() => {
      if (!document.hidden) update();
    }, INTERVAL);
    return () => {
      current = false;
      clearInterval(timer);
    };
    // Snapshot refreshes must not turn this into a GitHub request loop.
  }, [branchKey, tip, version]);
  return found?.key === branchKey ? found.pull : null;
}
