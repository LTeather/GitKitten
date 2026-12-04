import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Commit } from '../types';

// One GitHub lookup per repository per session; failures just mean initials.
const cache = new Map<string, Promise<Record<string, string>>>();

/** GitHub's private commit emails carry the account ID, so need no lookup. */
const NOREPLY = /^(\d+)\+[^@]+@users\.noreply\.github\.com$/i;

export function noreplyAvatar(email: string): string | null {
  const id = NOREPLY.exec(email)?.[1];
  return id ? `https://avatars.githubusercontent.com/u/${id}?s=64&v=4` : null;
}

/** Find a GitHub avatar for each commit author, where GitHub knows the email. */
export function useAuthorAvatars(path: string, enabled: boolean) {
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  useEffect(() => {
    setAvatars({});
    if (!enabled || !path) return;
    let current = true;
    let lookup = cache.get(path);
    if (!lookup) {
      lookup = api
        .githubRemote(path)
        .then((remote) => (remote ? api.authorAvatars(remote.owner, remote.repo) : {}));
      cache.set(path, lookup);
      lookup.catch(() => cache.delete(path));
    }
    lookup
      .then((found) => {
        if (current) setAvatars(found);
      })
      .catch(() => {
        /* Offline, private without access, or not on GitHub: keep initials. */
      });
    return () => {
      current = false;
    };
  }, [path, enabled]);
  return (commit: Commit) => avatars[commit.email.toLowerCase()] ?? noreplyAvatar(commit.email);
}
