import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { AvatarLookup, noreplyAvatar } from '../avatars';
import type { Commit } from '../types';

// Kept per repository for the session; failures just mean initials.
const cache = new Map<string, AvatarLookup>();

function lookupFor(path: string) {
  let lookup = cache.get(path);
  if (!lookup) {
    const authors = new Map<string, string | null>();
    lookup = new AvatarLookup(
      async (from) => {
        const remote = await api.githubRemote(path);
        if (!remote) throw new Error('Not on GitHub');
        return api.authorAvatars(remote.owner, remote.repo, from);
      },
      async (email) => {
        if (authors.has(email)) return authors.get(email)!;
        const url = await api.authorAvatar(email);
        authors.set(email, url);
        return url;
      },
    );
    cache.set(path, lookup);
  }
  return lookup;
}

/** Find a GitHub avatar for each commit author, where GitHub knows the email. */
export function useAuthorAvatars(path: string, enabled: boolean) {
  const lookup = enabled && path ? lookupFor(path) : null;
  const [version, setVersion] = useState(0);
  useEffect(() => lookup?.subscribe(() => setVersion((version) => version + 1)), [lookup]);
  const wantAvatars = useCallback((commits: Commit[]) => void lookup?.want(commits), [lookup]);
  // Another function once more avatars are known, so memoized views show them.
  const avatarFor = useCallback(
    ({ email }: { email: string }) => (lookup ? lookup.avatar(email) : noreplyAvatar(email)),
    [lookup, version],
  );
  return { avatarFor, wantAvatars };
}
