import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { CURRENT_FETCH_INTERVAL, PROJECT_FETCH_INTERVAL, recordFetch } from '../sync';
import type { RemoteStatus } from '../types';

/** How often coming back to the window looks at the other projects again. */
const FOCUS_INTERVAL = 30_000;
/** How long after start-up the first background fetch of other projects waits. */
const FIRST_PROJECT_FETCH = 30_000;

interface Options {
  /** Signed in, so repositories may be read. */
  enabled: boolean;
  /** The open repository, or an empty string. */
  current: string;
  /** Recent projects to keep an eye on. */
  projects: string[];
  /** A mutation is running in the open repository. */
  busy: boolean;
  /** Reloads the open repository, so the sync button shows what arrived. */
  refresh: () => Promise<void>;
}

/**
 * Background fetches, like GitHub Desktop: the open repository every 5 minutes
 * and the other recent projects every 15. Fetching only updates remote-tracking
 * refs, so nothing is pulled; the counts show what is waiting. Failures (offline,
 * credentials needed, a moved folder) are quiet and keep the last known counts.
 * Coming back to the window also looks for changes made elsewhere, without fetching.
 */
export function useRemoteStatus({ enabled, current, projects, busy, refresh }: Options) {
  const [statuses, setStatuses] = useState<Record<string, RemoteStatus>>({});
  const latest = useRef({ current, projects, busy, refresh });
  latest.current = { current, projects, busy, refresh };

  const store = (path: string, status: RemoteStatus | null) =>
    setStatuses((all) => {
      if (!status) {
        if (!(path in all)) return all;
        const next = { ...all };
        delete next[path];
        return next;
      }
      const known = all[path];
      const same =
        known &&
        known.upstream === status.upstream &&
        known.ahead === status.ahead &&
        known.behind === status.behind &&
        known.dirty === status.dirty;
      return same ? all : { ...all, [path]: status };
    });

  // The open repository: fetch, then reload so the sync button can say "Pull".
  useEffect(() => {
    if (!enabled || !current) return;
    let stopped = false;
    const timer = window.setInterval(() => {
      if (latest.current.busy || latest.current.current !== current) return;
      void api
        .remoteStatus(current, true)
        .then(async (status) => {
          if (stopped) return;
          if (status.fetched) recordFetch(current);
          store(current, status);
          await latest.current.refresh();
        })
        .catch(() => undefined);
    }, CURRENT_FETCH_INTERVAL);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      // Leaving a repository: refresh its counts from what it already knows.
      void api
        .remoteStatus(current, false)
        .then((status) => store(current, status))
        .catch(() => undefined);
    };
  }, [enabled, current]);

  // The other projects, one at a time so a long list never runs Git in parallel.
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const visit = async (fetch: boolean) => {
      for (const path of latest.current.projects) {
        if (stopped) return;
        if (path === latest.current.current) continue;
        try {
          const status = await api.remoteStatus(path, fetch);
          if (stopped) return;
          if (status.fetched) recordFetch(path);
          store(path, status);
        } catch {
          if (!stopped) store(path, null);
        }
      }
    };
    // Rounds wait for each other too.
    let running: Promise<void> | null = null;
    let checked = 0;
    const check = (fetch: boolean) => {
      const round: Promise<void> = (running ?? Promise.resolve())
        .then(() => visit(fetch))
        .finally(() => {
          checked = Date.now();
          if (running === round) running = null;
        });
      running = round;
    };
    const focused = () => {
      if (!running && Date.now() - checked >= FOCUS_INTERVAL) check(false);
    };
    window.addEventListener('focus', focused);
    // Counts from the last fetch at once, then fresh ones shortly after start-up.
    check(false);
    const first = window.setTimeout(() => check(true), FIRST_PROJECT_FETCH);
    const timer = window.setInterval(() => check(true), PROJECT_FETCH_INTERVAL);
    return () => {
      stopped = true;
      window.removeEventListener('focus', focused);
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [enabled]);

  return statuses;
}
