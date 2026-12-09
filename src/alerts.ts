// Which review requests and failed checks are new, and how to say so.
export interface Alert {
  /** `owner/name`. */
  repo: string;
  number: number;
  title: string;
}
export interface Alerts {
  reviews: Alert[];
  failing: Alert[];
}
/** What has already been reported, as `owner/name#12`. */
export interface SeenAlerts {
  reviews: string[];
  failing: string[];
}
/** What a notice is about, which its Open button shows. */
export interface NoticeTarget {
  /** `owner/name`. */
  repo: string;
  pull?: number;
  run?: number;
}
export interface Notice {
  title: string;
  body: string;
  target?: NoticeTarget;
}

/** Beyond this many at once, one summary is kinder than a pile of notices. */
const MAX_NOTICES = 3;
/** GitHub returns this many at most, so a full list may be missing older ones. */
const FULL = 50;
const key = (alert: Alert) => `${alert.repo}#${alert.number}`;

/** Compare with what was seen before; the very first look only remembers. */
export function newAlerts(
  seen: SeenAlerts | null,
  next: Alerts,
  wanted: { reviews: boolean; checks: boolean } = { reviews: true, checks: true },
) {
  const notices: Notice[] = [];
  const add = (kind: keyof Alerts, on: boolean, one: string, many: string) => {
    const fresh = seen && on ? next[kind].filter((alert) => !seen[kind].includes(key(alert))) : [];
    if (fresh.length > MAX_NOTICES)
      notices.push({
        title: `${fresh.length} ${many}`,
        body: `${fresh.slice(0, 2).map(key).join(', ')} and ${fresh.length - 2} more`,
      });
    else
      notices.push(
        ...fresh.map((alert) => ({
          title: one,
          body: `${alert.title} (${key(alert)})`,
          target: { repo: alert.repo, pull: alert.number },
        })),
      );
    const keys = next[kind].map(key);
    return next[kind].length < FULL
      ? keys
      : [...new Set([...keys, ...(seen?.[kind] ?? [])])].slice(0, 500);
  };
  const reviews = add('reviews', wanted.reviews, 'Review requested', 'new review requests');
  const failing = add(
    'failing',
    wanted.checks,
    'Checks failed',
    'pull requests with failed checks',
  );
  return { notices, seen: { reviews, failing } as SeenAlerts };
}

export interface StartedRun {
  id: number;
  /** Counts up when the run is started again. */
  attempt: number;
  name: string;
  title: string;
  branch: string;
  event: string;
  status: string;
  conclusion: string | null;
  /** The pull requests it ran for. */
  pulls: number[];
}
export const runFinished = (run: StartedRun) => run.status === 'completed';
const runKey = (run: StartedRun) => `${run.id}:${run.attempt}`;
const FAILED = ['failure', 'timed_out', 'startup_failure'];

/**
 * Runs that finished since the last look at a repository; the first look only
 * remembers. Cancelled and skipped runs, and scheduled ones that pass, are not news.
 */
export function finishedRuns(
  repo: string,
  seen: ReadonlySet<string> | undefined,
  runs: StartedRun[],
  /** Whether a run's failure is already reported as its pull request's. */
  reported: (run: StartedRun) => boolean = () => false,
  /** Whether a run's result should be announced; others are only remembered. */
  wanted: (run: StartedRun) => boolean = () => true,
) {
  const finished = runs.filter(runFinished);
  const news = seen
    ? finished.filter((run) => {
        if (seen.has(runKey(run)) || !wanted(run)) return false;
        if (run.conclusion === 'success') return run.event !== 'schedule';
        return FAILED.includes(run.conclusion ?? '') && !reported(run);
      })
    : [];
  const failed = news.filter((run) => run.conclusion !== 'success');
  const notices: Notice[] =
    news.length > MAX_NOTICES
      ? [
          {
            title: `${news.length} actions finished`,
            body: `${repo}: ${news.length - failed.length} succeeded, ${failed.length} failed`,
          },
        ]
      : news.map((run) => ({
          title: `${run.name || 'Workflow'} ${run.conclusion === 'success' ? 'succeeded' : 'failed'}`,
          body: `${run.title} (${repo}${run.branch ? `, ${run.branch}` : ''})`,
          target: { repo, run: run.id },
        }));
  return { notices, failed, seen: new Set(finished.map(runKey)) };
}

const storageKey = (login: string) => `gitkitten-alerts:${login}`;
export function loadSeen(login: string): SeenAlerts | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(login)) ?? 'null');
    const list = (items: unknown) =>
      Array.isArray(items) && items.every((item) => typeof item === 'string');
    return value && list(value.reviews) && list(value.failing) ? value : null;
  } catch {
    return null;
  }
}
export function saveSeen(login: string, seen: SeenAlerts) {
  try {
    localStorage.setItem(storageKey(login), JSON.stringify(seen));
  } catch {
    // Without storage, the next start just looks afresh.
  }
}
