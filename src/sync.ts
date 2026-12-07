import type { Snapshot } from './types';

export interface SyncAction {
  action: 'fetch' | 'pull' | 'push' | 'publish' | 'publish_repo' | 'none';
  remote: string;
  title: string;
  detail: string;
  count: number;
}

/**
 * The toolbar's main sync action. `tags` counts tags made in the app that wait
 * for the next push, which GitHub Desktop also offers as something to push.
 */
export function syncAction(snapshot: Snapshot, preferredRemote = '', tags = 0): SyncAction {
  const tracking = [...snapshot.remotes]
    .sort((a, b) => b.length - a.length)
    .find((remote) => snapshot.upstream?.startsWith(`${remote}/`));
  const remote =
    tracking ||
    (snapshot.remotes.includes(preferredRemote) ? preferredRemote : snapshot.remotes[0]) ||
    '';
  if (!remote)
    // Like GitHub Desktop: a repository with no remote can be published to GitHub.
    return snapshot.references.some((ref) => ref.current)
      ? {
          action: 'publish_repo',
          remote,
          title: 'Publish repository',
          detail: 'Create it on GitHub and push',
          count: 0,
        }
      : {
          action: 'none',
          remote,
          title: 'Publish repository',
          detail: 'Make your first commit to publish',
          count: 0,
        };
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
  if (snapshot.ahead > 0 || tags > 0)
    return {
      action: 'push',
      remote,
      title: `Push ${remote}`,
      detail: pushLabel(snapshot.ahead, tags),
      count: snapshot.ahead + tags,
    };
  return {
    action: 'fetch',
    remote,
    title: `Fetch ${remote}`,
    detail: 'Check for remote changes',
    count: 0,
  };
}

/** How often the open repository and the other recent projects fetch by themselves. */
export const CURRENT_FETCH_INTERVAL = 5 * 60_000;
export const PROJECT_FETCH_INTERVAL = 15 * 60_000;

const fetchKey = (root: string) => `gitkitten.fetch.${root}`;
/** When a repository last fetched (ISO 8601), or an empty string. */
export function lastFetched(root: string): string {
  try {
    return localStorage.getItem(fetchKey(root)) || '';
  } catch {
    return '';
  }
}
export function recordFetch(root: string, when = new Date()): string {
  const timestamp = when.toISOString();
  try {
    localStorage.setItem(fetchKey(root), timestamp);
  } catch {
    // The time is a convenience; ignore unavailable storage.
  }
  return timestamp;
}

/** What a push would send, such as "2 commits and 1 tag to push"; empty when nothing. */
function pushLabel(commits: number, tags: number): string {
  const parts = [
    commits ? `${commits} ${commits === 1 ? 'commit' : 'commits'}` : '',
    tags ? `${tags} ${tags === 1 ? 'tag' : 'tags'}` : '',
  ].filter(Boolean);
  return parts.length ? `${parts.join(' and ')} to push` : '';
}

/** A short description of commits to pull, and commits and tags to push, for tooltips and labels. */
export function countsLabel(ahead: number, behind: number, tags = 0): string {
  return [
    behind ? `${behind} ${behind === 1 ? 'commit' : 'commits'} to pull` : '',
    pushLabel(ahead, tags),
  ]
    .filter(Boolean)
    .join(', ');
}
