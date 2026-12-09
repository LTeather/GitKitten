import { useEffect, useRef } from 'react';
import {
  finishedRuns,
  loadSeen,
  newAlerts,
  runFinished,
  saveSeen,
  type Notice,
  type NoticeTarget,
} from '../alerts';
import { api } from '../api';
import type { GitHubRemote } from '../github';
import { isMuted, mutedWorkflows } from '../mutes';
import type { Settings, Snapshot } from '../types';

const FIRST_CHECK = 15_000;
// GitHub only pushes events to web servers, so a desktop app has to ask. These
// stay far below its limits of 30 searches a minute and 5,000 requests an hour.
const CHECK_INTERVAL = 60_000;
/** Runs in projects that are not open are asked about less often. */
const PROJECT_INTERVAL = 5 * 60_000;
/** While a run is under way, its result is worth asking for sooner. */
const RUNNING_INTERVAL = 15_000;
/** How long GitHub needs to start workflows after a push. */
const AFTER_PUSH = 10_000;
/** How soon after a desktop notification returning to the window goes to it. */
const FOLLOW_WINDOW = 60_000;
/** Projects whose runs are followed: the open one, then the most recent. */
const MAX_PROJECTS = 10;

/** The kinds of notification that are turned on. */
export function alertKinds(settings: Settings) {
  const on = settings.notifications !== false;
  const actions = on && settings.notifyActions !== false;
  const successes = actions && settings.notifyActionSuccesses !== false;
  const failures = actions && settings.notifyActionFailures !== false;
  return {
    reviews: on && settings.notifyReviews !== false,
    checks: on && settings.notifyChecks !== false,
    actions: successes || failures,
    successes,
    failures,
  };
}

/**
 * Looks for new review requests, failed checks and finished workflow runs while
 * the app runs. They show in the app when it is in front, and as desktop
 * notifications when it is not. Being offline or rate limited is quiet; the next
 * check catches up.
 */
export function useAlerts({
  enabled,
  kinds,
  login,
  snapshot,
  projects,
  show,
  follow,
}: {
  enabled: boolean;
  kinds: ReturnType<typeof alertKinds>;
  login: string | null;
  snapshot: Snapshot | null;
  /** Recent projects, newest first. */
  projects: string[];
  /** Show a notice inside the app. */
  show: (message: string) => void;
  /** Go to what a desktop notification was about. */
  follow: (target: NoticeTarget) => void;
}) {
  const open = snapshot?.root ?? '';
  const latest = useRef({ kinds, open, projects, show, follow });
  latest.current = { kinds, open, projects, show, follow };
  // Pull requests already reported as failing, whichever check noticed first.
  const failing = useRef(new Set<string>());
  const pushed = useRef<(() => void) | null>(null);
  // Desktop notifications cannot say they were clicked, but clicking one brings the
  // window forward: coming back soon after the latest one goes to what it was about.
  const sent = useRef<{ target: NoticeTarget; at: number } | null>(null);
  const tell = async ({ title, body, target }: Notice) => {
    if (document.hasFocus()) latest.current.show(`${title}: ${body}`);
    else {
      sent.current = target ? { target, at: Date.now() } : null;
      await api.notify(title, body).catch(() => undefined);
    }
  };
  useEffect(() => {
    const back = () => {
      const notice = sent.current;
      sent.current = null;
      if (notice && Date.now() - notice.at < FOLLOW_WINDOW) latest.current.follow(notice.target);
    };
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, []);
  // Nothing is offered again for an account that signed out.
  useEffect(() => {
    sent.current = null;
  }, [login, enabled]);

  const pulls = enabled && !!login && (kinds.reviews || kinds.checks);
  useEffect(() => {
    if (!pulls || !login) return;
    let stopped = false;
    const check = async () => {
      try {
        const found = await api.githubAlerts();
        if (stopped) return;
        const { kinds } = latest.current;
        // A kind that is off is still remembered, so turning it on is not a flood.
        const before = loadSeen(login);
        const known = before && {
          ...before,
          failing: [...before.failing, ...failing.current],
        };
        const { notices, seen } = newAlerts(known, found, kinds);
        failing.current = new Set(kinds.checks ? seen.failing : []);
        saveSeen(login, seen);
        for (const notice of notices) await tell(notice);
      } catch {
        // Try again next time.
      }
    };
    const first = window.setTimeout(() => void check(), FIRST_CHECK);
    const timer = window.setInterval(() => void check(), CHECK_INTERVAL);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [pulls, login]);

  const runs = enabled && !!login && kinds.actions;
  useEffect(() => {
    if (!runs || !login) return;
    let stopped = false;
    let timer = 0;
    const remotes = new Map<string, GitHubRemote | null>();
    const seen = new Map<string, ReadonlySet<string>>();
    /** Whether a run is still under way there. */
    const checkProject = async (path: string, done: Set<string>) => {
      if (!remotes.has(path)) remotes.set(path, await api.githubRemote(path));
      const remote = remotes.get(path);
      const repo = remote && `${remote.owner}/${remote.repo}`;
      if (!repo || done.has(repo)) return false;
      done.add(repo);
      const found = await api.githubStartedRuns(remote.owner, remote.repo, login);
      if (stopped) return false;
      const keys = (numbers: number[]) => numbers.map((number) => `${repo}#${number}`);
      const { kinds } = latest.current;
      const result = finishedRuns(
        repo,
        seen.get(repo),
        found,
        (run) => keys(run.pulls).some((key) => failing.current.has(key)),
        (run) =>
          (run.conclusion === 'success' ? kinds.successes : kinds.failures) &&
          !isMuted(mutedWorkflows(), { repo, workflow: run.name }),
      );
      seen.set(repo, result.seen);
      for (const run of result.failed) for (const key of keys(run.pulls)) failing.current.add(key);
      for (const notice of result.notices) await tell(notice);
      return found.some((run) => !runFinished(run));
    };
    const schedule = (delay: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void check(), delay);
    };
    let running = false;
    let again = false;
    let checkedAll = -Infinity;
    /** Projects with a run under way. */
    const busy = new Set<string>();
    const check = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      const { open, projects } = latest.current;
      const all = Date.now() - checkedAll >= PROJECT_INTERVAL;
      if (all) checkedAll = Date.now();
      const paths = new Set([open, ...busy, ...(all ? projects : [])].filter(Boolean));
      const done = new Set<string>();
      for (const path of [...paths].slice(0, MAX_PROJECTS)) {
        if (stopped) return;
        // A moved folder or a repository without Actions does not stop the rest.
        if (await checkProject(path, done).catch(() => false)) busy.add(path);
        else busy.delete(path);
      }
      running = false;
      if (stopped) return;
      schedule(again ? AFTER_PUSH : busy.size ? RUNNING_INTERVAL : CHECK_INTERVAL);
      again = false;
    };
    pushed.current = () => schedule(AFTER_PUSH);
    schedule(FIRST_CHECK);
    return () => {
      stopped = true;
      pushed.current = null;
      window.clearTimeout(timer);
    };
  }, [runs, login]);

  // The upstream moves on GitHub's side after a push, which is when runs start.
  const tip = snapshot?.references.find(
    (ref) => ref.name === `refs/remotes/${snapshot.upstream}`,
  )?.oid;
  const before = useRef({ open, tip });
  useEffect(() => {
    if (before.current.open === open && tip && before.current.tip !== tip) pushed.current?.();
    before.current = { open, tip };
  }, [open, tip]);
}
