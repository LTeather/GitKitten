import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { avatarsOf, type GitHubRemote } from '../github';
import { errorMessage } from '../types';

/** GitHub lists 100 at a time; this many pages are enough to filter through. */
const MAX_PAGES = 5;

/** A repository's labels or assignable people, loaded the first time they are asked for. */
export function useRepositoryNames(
  resource: 'labels' | 'assignees',
  remote: GitHubRemote,
  onError: (message: string) => void,
) {
  const [names, setNames] = useState<string[] | null>(null);
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const request = useRef(0);
  const started = useRef(false);
  const { owner, repo } = remote;
  useEffect(() => {
    started.current = false;
    setNames(null);
    setAvatars({});
    return () => {
      request.current++;
    };
  }, [resource, owner, repo]);
  const load = () => {
    if (started.current) return;
    started.current = true;
    const current = ++request.current;
    void (async () => {
      const found: string[] = [];
      const pictures: Record<string, string> = {};
      for (let page = 1; page <= MAX_PAGES; page++) {
        const list = await api.github<
          { name?: string; login?: string; avatar_url?: string | null }[]
        >(resource, page, owner, repo);
        found.push(...list.map((item) => item.name ?? item.login ?? '').filter(Boolean));
        Object.assign(pictures, avatarsOf(list));
        if (list.length < 100) break;
      }
      if (current !== request.current) return;
      setNames(found);
      setAvatars(pictures);
    })().catch((error) => {
      if (current !== request.current) return;
      started.current = false;
      setNames([]);
      onError(errorMessage(error));
    });
  };
  return { names, avatars, load };
}
