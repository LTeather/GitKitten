import { useCallback, useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { api, desktop } from '../api';
import { errorMessage, isCancelled, type Commit, type Mutation, type Snapshot } from '../types';
import { arrivedCommits, rewrittenCommits, sameHistory, sameSnapshot } from '../historyIndex';
import { useBrief } from './useBrief';
import { hiddenRefs, useHiddenRefs } from '../hiddenRefs';

/** Shown on the sync button. They can take minutes, so edits made meanwhile still appear. */
export const TRANSFERS = ['fetch', 'pull', 'pull_ff_only', 'push', 'push_force_lease'];
/** They leave another branch checked out, which the history then shows. */
const FOLLOWED = ['checkout', 'checkout_remote', 'branch_create'];
/** How many commits are read at first, and added each time older ones are wanted. */
const PAGE = 250;
const MOST = 50000;
/** Each read starts from the newest commit, so longer histories grow in larger steps. */
const nextLimit = (loaded: number) =>
  Math.min(MOST, loaded + Math.max(PAGE, Math.floor(loaded / 2)));
const NONE: ReadonlySet<string> = new Set();
/** What the history shows: one reference or all of them, and one file or all of them. */
export interface HistoryView {
  reference: string;
  historyFile: string;
}
/** Identifies a view of history: new commits only count within the same one. */
const viewKey = (view: { path: string; hidden: string[] } & HistoryView) =>
  JSON.stringify([view.path, view.reference, view.historyFile, view.reference ? [] : view.hidden]);
/** What the history leaves out: hidden branches, only while it shows all of them. */
const leftOut = (view: { reference: string; hidden: string[] }) =>
  view.reference ? undefined : view.hidden;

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
  const [limit, setLimit] = useState(PAGE);
  // The limit the commits on screen were read with.
  const [loaded, setLoaded] = useState(PAGE);
  const [loading, setLoading] = useState(false);
  // The repository being opened, while the previous one is still on screen.
  const [openingPath, setOpeningPath] = useState<string | null>(null);
  // The mutation being run, until the view shows its result.
  const [running, setRunning] = useState<Mutation | null>(null);
  // Counts the transfers that succeeded, for the sync button to finish its progress bar.
  const [synced, setSynced] = useState(0);
  // Counts completed refreshes: working-tree contents can change while the snapshot does not.
  const [revision, setRevision] = useState(0);
  // Long enough for their animations in _motion.scss to finish.
  const [arrived, setArrived] = useBrief(NONE, 1600);
  // Arrived commits that took the place of others, as amending or rebasing does.
  const [rewritten, setRewritten] = useBrief(NONE, 1600);
  const shown = useRef({ view: '', limit: 0, commits: [] as Commit[] });
  // Whether commits or references may have changed since the history was last read.
  const historyDue = useRef(true);
  const active = useRef({ path, reference, limit, historyFile, hidden: [] as string[] });
  // Branches the graph leaves out, chosen on this device.
  const hidden = useHiddenRefs(path);
  active.current = { path, reference, limit, historyFile, hidden };
  const generation = useRef(0);
  const mutationRunning = useRef<Mutation | null>(null);
  const opening = useRef(false);
  const navigation = useRef(0);

  const refreshing = useRef(false);
  // The next read shows the branch that is checked out by then.
  const following = useRef(false);
  // The branch last seen checked out, kept while a rebase or bisect detaches HEAD.
  const branch = useRef('');
  // Callers waiting for a read that starts after they asked.
  const waiting = useRef<(() => void)[]>([]);
  /**
   * Resolves once a read started after this call has landed, whatever follows it. Edited
   * working files leave the history as it is, so `filesOnly` does not read it again.
   */
  const load = useCallback(
    (filesOnly: boolean): Promise<void> => {
      if (!filesOnly) historyDue.current = true;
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
              current.hidden === active.current.hidden &&
              current.limit === active.current.limit;
            const follow = following.current;
            following.current = false;
            const due = historyDue.current;
            historyDue.current = false;
            const known = shown.current;
            const keep = !due && known.view === viewKey(current) && known.limit === current.limit;
            let applied = false;
            try {
              const [next, read] = await Promise.all([
                api.repository(current.path),
                follow
                  ? null
                  : keep
                    ? { commits: known.commits }
                    : api
                        .history(
                          current.path,
                          current.limit,
                          current.reference,
                          current.historyFile,
                          leftOut(current),
                        )
                        .then(
                          (commits) => ({ commits }),
                          (error: unknown) => ({ error }),
                        ),
              ]);
              // A branch that was renamed or deleted has no history left to show either.
              const gone =
                current.reference.startsWith('refs/') &&
                !next.references.some((ref) => ref.name === current.reference);
              const reference = next.references.find((ref) => ref.current)?.name ?? '';
              // Also switched by a terminal, or by a checkout that then failed to bring the
              // changes along. A renamed branch is still the same one.
              const switched =
                !!reference &&
                reference !== branch.current &&
                next.references.some((ref) => ref.name === branch.current);
              let view = current;
              let history: Commit[];
              if (!read || gone || switched) {
                view = {
                  path: current.path,
                  reference,
                  historyFile: '',
                  limit: PAGE,
                  hidden: current.hidden,
                };
                history = await api.history(
                  view.path,
                  view.limit,
                  view.reference,
                  '',
                  leftOut(view),
                );
              } else if ('error' in read) throw read.error;
              else history = read.commits;
              if (isCurrent()) {
                applied = true;
                if (reference) branch.current = reference;
                if (view !== current) {
                  active.current = view;
                  setReference(view.reference);
                  setHistoryFile('');
                  setLimit(view.limit);
                }
                // Keep unchanged state so views not affected by a file event stay put.
                setSnapshot((previous) => (sameSnapshot(previous, next) ? previous : next));
                const key = viewKey(view);
                if (shown.current.view !== key) {
                  setArrived(NONE);
                  setRewritten(NONE);
                } else if (!sameHistory(shown.current.commits, history)) {
                  const added = arrivedCommits(shown.current.commits, history);
                  setArrived(added);
                  setRewritten(rewrittenCommits(shown.current.commits, history, added));
                }
                shown.current = { view: key, limit: view.limit, commits: history };
                setCommits((previous) => (sameHistory(previous, history) ? previous : history));
                setLoaded(view.limit);
                setRevision((value) => value + 1);
              }
            } catch (error) {
              if (isCurrent()) reportError(errorMessage(error));
            } finally {
              if (!applied) {
                historyDue.current ||= due;
                following.current ||= follow && current.path === active.current.path;
              }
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
    },
    [reportError, setArrived],
  );
  const refresh = useCallback(() => load(false), [load]);

  useEffect(() => {
    void refresh();
  }, [path, reference, historyFile, limit, hidden, refresh]);
  useEffect(() => {
    if (!path || !desktop) return;
    let timeout: ReturnType<typeof setTimeout>;
    // What the next refresh answers for: nothing yet, working files, or everything.
    let due: 'files' | 'all' | null = null;
    const update = () => {
      // Out of sight, changes wait until the window is seen again.
      if (!due || document.hidden) return;
      const filesOnly = due === 'files';
      due = null;
      // Half of a merge or rebase is not worth showing: it refreshes when it ends.
      const action = mutationRunning.current?.action;
      if (!action || TRANSFERS.includes(action)) void load(filesOnly);
    };
    const schedule = (filesOnly: boolean) => {
      due = filesOnly && due !== 'all' ? 'files' : 'all';
      clearTimeout(timeout);
      timeout = setTimeout(update, 400);
    };
    const focused = () => schedule(false);
    const unlisten = [
      listen<string>('repository-changed', (event) => {
        if (event.payload === path) schedule(false);
      }),
      listen<string>('working-files-changed', (event) => {
        if (event.payload === path) schedule(true);
      }),
    ];
    void api
      .watch(path)
      .catch((error) => reportError(`Automatic refresh unavailable: ${errorMessage(error)}`));
    window.addEventListener('focus', focused);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener('focus', focused);
      document.removeEventListener('visibilitychange', update);
      unlisten.forEach((listening) => void listening.then((stop) => stop()));
    };
  }, [path, load, reportError]);

  /** Opens a repository, optionally filtered to a reference that still exists. */
  const open = useCallback(
    async (nextPath: string, initialReference = '') => {
      const request = ++navigation.current;
      ++generation.current;
      opening.current = true;
      setOpeningPath(nextPath);
      setLoading(true);
      try {
        const next = await api.repository(nextPath);
        const filter = next.references.some((ref) => ref.name === initialReference)
          ? initialReference
          : '';
        const hiding = hiddenRefs(next.root);
        const history = await api.history(next.root, PAGE, filter, '', filter ? undefined : hiding);
        if (request !== navigation.current) return;
        active.current = {
          path: next.root,
          reference: filter,
          limit: PAGE,
          historyFile: '',
          hidden: hiding,
        };
        following.current = false;
        branch.current = next.references.find((ref) => ref.current)?.name ?? '';
        shown.current = { view: viewKey(active.current), limit: PAGE, commits: history };
        setArrived(NONE);
        setSnapshot(next);
        setCommits(history);
        setReference(filter);
        setHistoryFile('');
        setLimit(PAGE);
        setLoaded(PAGE);
        setPath(next.root);
        return next;
      } finally {
        if (request === navigation.current) {
          opening.current = false;
          setOpeningPath(null);
          setLoading(false);
        }
      }
    },
    [setArrived],
  );

  const mutate = useCallback(
    async (request: Mutation): Promise<boolean> => {
      // While another repository opens, the one on screen is on its way out.
      if (mutationRunning.current || opening.current || !active.current.path) return false;
      mutationRunning.current = request;
      setRunning(request);
      let failure: { error: unknown } | null = null;
      try {
        await api.mutate(active.current.path, request);
      } catch (error) {
        failure = { error };
      }
      if (!failure && FOLLOWED.includes(request.action)) following.current = true;
      // Stay busy until the result is on screen, then report it: never an idle-looking
      // app with the old state, or an error about conflicts that are not listed yet.
      await refresh();
      mutationRunning.current = null;
      setRunning(null);
      if (!failure && TRANSFERS.includes(request.action)) setSynced((count) => count + 1);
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
    setOpeningPath(null);
    active.current = { path: '', reference: '', limit: PAGE, historyFile: '', hidden: [] };
    following.current = false;
    branch.current = '';
    shown.current = { view: '', limit: 0, commits: [] };
    if (desktop) void api.watch(null).catch(() => undefined);
    setPath('');
    setSnapshot(null);
    setCommits([]);
    setReference('');
    setHistoryFile('');
    setLoading(false);
  }, []);

  /** Show another part of history: its newest commits, as many as `limit`. */
  const show = useCallback((view: Partial<HistoryView>, limit = PAGE) => {
    if (view.reference !== undefined) setReference(view.reference);
    if (view.historyFile !== undefined) setHistoryFile(view.historyFile);
    setLimit(limit);
  }, []);
  /** Refresh and show the history of the branch that is checked out. */
  const showCurrent = useCallback(() => {
    following.current = true;
    return refresh();
  }, [refresh]);
  /** Read older commits too, or try again when that failed. */
  const loadMore = () => {
    if (limit > loaded) void refresh();
    else setLimit(nextLimit(loaded));
  };

  return {
    path,
    snapshot,
    revision,
    commits,
    arrived,
    rewritten,
    reference,
    historyFile,
    show,
    showCurrent,
    loading,
    openingPath,
    running,
    synced,
    busy: running?.action.replaceAll('_', ' ') ?? '',
    open,
    close,
    mutate,
    refresh,
    loaded,
    hasMore: commits.length >= loaded && loaded < MOST,
    loadMore,
  };
}
