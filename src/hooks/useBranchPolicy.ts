import { useEffect, useState } from 'react';
import { api } from '../api';
import { policyBranch } from '../branchPolicy';
import type { BranchPolicy, Snapshot } from '../types';

export function useBranchPolicy(snapshot: Snapshot | null) {
  const root = snapshot?.root,
    branch = snapshot?.branch,
    upstream = snapshot?.upstream;
  const urls = JSON.stringify(snapshot?.remoteUrls);
  const key = JSON.stringify([root, branch, upstream, urls]);
  const [value, setValue] = useState<{
    key: string;
    policy: BranchPolicy;
    remote: string;
    branch: string;
  } | null>(null);
  useEffect(() => {
    if (!snapshot || branch === 'HEAD') return;
    let current = true;
    const check = async () => {
      try {
        const remote = await api.githubRemote(snapshot.root);
        if (!remote) return;
        const name = policyBranch(snapshot, remote.remote);
        const policy = await api.branchPolicy(remote.owner, remote.repo, name);
        if (current) setValue({ key, policy, remote: remote.remote, branch: name });
      } catch {
        if (current) setValue(null);
      }
    };
    void check();
    const timer = window.setInterval(() => {
      if (!document.hidden) void check();
    }, 300_000);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
    // Snapshot refreshes must not turn this into a GitHub request loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return value?.key === key ? value : null;
}
