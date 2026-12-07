import { useCallback, useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { api, desktop } from '../api';
import { errorMessage, isCancelled, type Commit, type Mutation, type Snapshot } from '../types';
import { arrivedCommits, sameHistory, sameSnapshot } from '../historyIndex';
import { useBrief } from './useBrief';

/** Shown on the sync button. They can take minutes, so edits made meanwhile still appear. */
export const TRANSFERS = ['fetch', 'pull', 'pull_ff_only', 'push', 'push_force_lease'];
const NONE: ReadonlySet<string> = new Set();
/** Identifies a view of history: new commits only count within the same one. */
const viewKey = (view: { path: string; reference: string; historyFile: string }) =>
  JSON.stringify([view.path, view.reference, view.historyFile]);

export function useRepository(
  reportError: (message: string) => void,
  /** A transfer the user stopped, such as "push". */
  onCancelled: (action: string) => void,
  /** Offered a failure first; true when it was answered with something better. */
  onFailure: (request: Mutation, message: string) => boolean,
) {
  const [path, setPath] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [commits, setCommits] = useState<Commit[]>([]);
  const [reference, setReference] = useState('');
  // Show only the commits that changed this file (empty for all history).
  const [historyFile, setHistoryFile] = useState('');
  const [limit, setLimit] = useState(250);
  const [loading, setLoading] = useState(false);
  // The mutation being run, until the view shows its result.
  const [running, setRunning] = useState<Mutation | null>(null);
  // Counts completed refreshes: working-tree contents can change while the snapshot does not.
  const [revision, setRevision] = useState(0);
  // Long enough for their animations in _motion.scss to finish.
  const [arrived, setArrived] = useBrief(NONE, 1600);
  const shown = useRef({ view: '', commits: [] as Commit[] });
  const active = useRef({ path, reference, limit, historyFile });
  active.current = { path, reference, limit, historyFile };
  const generation = useRef(0);
  const mutationRunning = useRef<Mutation | null>(null);
  const opening = useRef(false);
  const navigation = useRef(0);

  const refreshing = useRef(false);
  // Callers waiting for a read that starts after they asked.
  const waiting = useRef<(() => void)[]>([]);
  /** Resolves once a read started after this call has landed, whatever follows it. */
  const refresh = useCallback((): Promise<void> => {
    if (!active.current.path || !desktop || opening.current) return Promise.resolve();
    const landed = new Promise<void>((resolve) => waiting.current.push(resolve));
    if (refreshing.current) return landed;
    refreshing.current = true;
    const run = async () => {
      setLoading(true);
      try {
        do {
          const current = active.current;
          if (!current.path || opening.current) break;
          const served = waiting.current.splice(0);
          const request = ++generation.current;
          const isCurrent = () =>
            request === generation.current &&
            current.path === active.current.path &&
            current.reference === active.current.reference &&
            current.historyFile === active.current.historyFile &&
            current.limit === active.current.limit;
          try {
            const [next, history] = await Promise.all([
              api.repository(current.path),
              api.history(current.path, current.limit, current.reference, current.historyFile),
            ]);
            if (isCurrent()) {
              // Keep unchanged state so views not affected by a file event stay put.
              setSnapshot((previous) => (sameSnapshot(previous, next) ? previous : next));
              const view = viewKey(current);
              if (shown.current.view !== view) setArrived(NONE);
              else if (!sameHistory(shown.current.commits, history))
                setArrived(arrivedCommits(shown.current.commits, history));
              shown.current = { view, commits: history };
              setCommits((previous) => (sameHistory(previous, history) ? previous : history));
              setRevision((value) => value + 1);
            }
          } catch (error) {
            if (isCurrent()) reportError(errorMessage(error));
          } finally {
            served.forEach((resolve) => resolve());
          }
        } while (waiting.current.length);
      } finally {
        refreshing.current = false;
        waiting.current.splice(0).forEach((resolve) => resolve());
        if (!opening.current) setLoading(false);
      }
    };
    void run();
    return landed;
  }, [reportError, setArrived]);

  useEffect(() => {
    void refresh();
  }, [path, reference, historyFile, limit, refresh]);
  useEffect(() => {
    if (!path || !desktop) return;
    let timeout: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        // Half of a merge or rebase is not worth showing: it refreshes when it ends.
        const action = mutationRunning.current?.action;
        if (!action || TRANSFERS.includes(action)) void refresh();
      }, 400);
    };
    const unlisten = listen<string>('repository-changed', (event) => {
      if (event.payload === path) schedule();
    });
    void api
      .watch(path)
      .catch((error) => reportError(`Automatic refresh unavailable: ${errorMessage(error)}`));
    window.addEventListener('focus', schedule);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener('focus', schedule);
      void unlisten.then((stop) => stop());
    };
  }, [path, refresh, reportError]);

  /** Opens a repository, optionally filtered to a reference that still exists. */
  const open = useCallback(
    async (nextPath: string, initialReference = '') => {
      const request = ++navigation.current;
      ++generation.current;
      opening.current = true;
      setLoading(true);
      try {
        const next = await api.repository(nextPath);
        const filter = next.references.some((ref) => ref.name === initialReference)
          ? initialReference
          : '';
        const history = await api.history(next.root, 250, filter);
        if (request !== navigation.current) return;
        active.current = { path: next.root, reference: filter, limit: 250, historyFile: '' };
        shown.current = { view: viewKey(active.current), commits: history };
        setArrived(NONE);
        setSnapshot(next);
        setCommits(history);
        setReference(filter);
        setHistoryFile('');
        setLimit(250);
        setPath(next.root);
        return next;
      } finally {
        if (request === navigation.current) {
          opening.current = false;
          setLoading(false);
        }
      }
    },
    [setArrived],
  );

  const mutate = useCallback(
    async (request: Mutation): Promise<boolean> => {
      if (mutationRunning.current || !active.current.path) return false;
      mutationRunning.current = request;
      setRunning(request);
      let failure: { error: unknown } | null = null;
      try {
        await api.mutate(active.current.path, request);
      } catch (error) {
        failure = { error };
      }
      // Stay busy until the result is on screen, then report it: never an idle-looking
      // app with the old state, or an error about conflicts that are not listed yet.
      await refresh();
      mutationRunning.current = null;
      setRunning(null);
      if (!failure) return true;
      const { error } = failure;
      if (isCancelled(error)) onCancelled(request.action.split('_')[0]);
      else if (!onFailure(request, errorMessage(error))) reportError(errorMessage(error));
      return false;
    },
    [refresh, reportError, onCancelled, onFailure],
  );

  const close = useCallback(() => {
    ++generation.current;
    ++navigation.current;
    opening.current = false;
    active.current = { path: '', reference: '', limit: 250, historyFile: '' };
    setPath('');
    setSnapshot(null);
    setCommits([]);
    setReference('');
    setHistoryFile('');
    setLoading(false);
  }, []);

  return {
    path,
    snapshot,
    revision,
    commits,
    arrived,
    reference,
    setReference,
    historyFile,
    setHistoryFile,
    loading,
    running,
    busy: running?.action.replaceAll('_', ' ') ?? '',
    open,
    close,
    mutate,
    refresh,
    hasMore: commits.length >= limit && limit < 50000,
    loadMore: () => setLimit((value) => Math.min(50000, value + 250)),
  };
}
