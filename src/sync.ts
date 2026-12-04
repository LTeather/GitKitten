import type { Snapshot } from './types';

export interface SyncAction {
  action: 'fetch' | 'pull' | 'push' | 'publish' | 'none';
  remote: string;
  title: string;
  detail: string;
  count: number;
}

export function syncAction(snapshot: Snapshot, preferredRemote = ''): SyncAction {
  const tracking = [...snapshot.remotes]
    .sort((a, b) => b.length - a.length)
    .find((remote) => snapshot.upstream?.startsWith(`${remote}/`));
  const remote =
    tracking ||
    (snapshot.remotes.includes(preferredRemote) ? preferredRemote : snapshot.remotes[0]) ||
    '';
  if (!remote)
    return { action: 'none', remote, title: 'No remote', detail: 'No remote configured', count: 0 };
  if (snapshot.branch === 'Detached HEAD')
    return {
      action: 'none',
      remote,
      title: 'Detached HEAD',
      detail: 'Check out a branch to sync',
      count: 0,
    };
  if (!snapshot.references.some((ref) => ref.current) && snapshot.branch !== 'Detached HEAD') {
    return {
      action: 'none',
      remote,
      title: 'Publish branch',
      detail: 'Make your first commit to publish',
      count: 0,
    };
  }
  if (!snapshot.upstream)
    return {
      action: 'publish',
      remote,
      title: 'Publish branch',
      detail: `Publish ${snapshot.branch} to ${remote}`,
      count: 0,
    };
  if (snapshot.behind > 0)
    return {
      action: 'pull',
      remote,
      title: `Pull ${remote}`,
      detail: snapshot.ahead
        ? `${snapshot.behind} behind · ${snapshot.ahead} ahead`
        : `${snapshot.behind} incoming ${snapshot.behind === 1 ? 'commit' : 'commits'}`,
      count: snapshot.behind,
    };
  if (snapshot.ahead > 0)
    return {
      action: 'push',
      remote,
      title: `Push ${remote}`,
      detail: `${snapshot.ahead} ${snapshot.ahead === 1 ? 'commit' : 'commits'} to push`,
      count: snapshot.ahead,
    };
  return {
    action: 'fetch',
    remote,
    title: `Fetch ${remote}`,
    detail: 'Check for remote changes',
    count: 0,
  };
}
