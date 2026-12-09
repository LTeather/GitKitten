import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { api } from '../api';
import { checksSummary, type Check, type GitHubRemote } from '../github';
import { CheckIcon } from './CheckIcon';
import { CheckList } from './CheckList';
import { Fold } from './Fold';
import { SleepingKitten } from './SleepingKitten';

/** Checks running longer than this have the kitten listen out for them. */
const LONG_RUNNING = 120_000;

type Remote = { owner: string; repo: string } | null;

// One request per commit for a short while, however many views show it.
const cache = new Map<string, { at: number; checks: Promise<Check[]> }>();
const FRESH = 60_000;

function loadChecks(owner: string, repo: string, sha: string, fresh = FRESH) {
  const key = `${owner}/${repo}@${sha}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < fresh) return hit.checks;
  const checks = api.githubChecks(owner, repo, sha);
  if (cache.size > 300) cache.clear();
  cache.set(key, { at: Date.now(), checks });
  checks.catch(() => cache.delete(key));
  return checks;
}

/** A commit's checks; null until loaded. `follow` asks again while some are running. */
function useChecks(remote: Remote, sha: string | undefined, follow = false) {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [round, setRound] = useState(0);
  const key = `${remote?.owner}/${remote?.repo}@${sha}`;
  useEffect(() => setChecks(null), [key]);
  useEffect(() => {
    if (!remote || !sha) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    void loadChecks(remote.owner, remote.repo, sha)
      .then((result) => {
        if (!current) return;
        setChecks(result);
        if (follow && result.some((check) => check.state === 'pending'))
          timer = setTimeout(() => setRound((value) => value + 1), FRESH);
      })
      .catch(() => undefined);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // `remote` is re-created by parents; the key compares its parts.
  }, [key, round, follow]);
  return checks;
}

/** A commit's checks in words beside its author, and the list of them when opened. */
export function CommitChecks({
  remote,
  sha,
  onError,
  children,
}: {
  remote: GitHubRemote | null;
  sha: string;
  onError?: (message: string) => void;
  /** The author, on the same row. */
  children: ReactNode;
}) {
  const checks = useChecks(remote, sha, true);
  const [open, setOpen] = useState(false);
  const state = checks && checksSummary(checks);
  const shown = checks && state && state !== 'neutral' && state !== 'skipped';
  const count = (state: Check['state']) => checks!.filter((check) => check.state === state).length;
  return (
    <>
      <div className="author-card">
        {children}
        {shown && (
          <button
            className={`commit-checks ${state}`}
            aria-expanded={open}
            data-tooltip={open ? 'Hide checks' : 'Show checks'}
            onClick={() => setOpen(!open)}
          >
            <CheckIcon state={state} size={16} />
            <span>
              <strong>
                {state === 'success'
                  ? 'Checks passed'
                  : state === 'failure'
                    ? `${count('failure')} failed`
                    : `${count('pending')} in progress`}
              </strong>
              <small>
                {count('success')} of {checks.length} passed
              </small>
            </span>
            <ChevronDown className="turning-chevron" size={13} aria-hidden="true" />
          </button>
        )}
      </div>
      {shown && (
        <Fold open={open}>
          {state === 'pending' &&
            checks.some(
              (check) =>
                check.state === 'pending' &&
                !!check.started_at &&
                Date.now() - Date.parse(check.started_at) > LONG_RUNNING,
            ) && (
              <p className="checks-waiting">
                <SleepingKitten width={44} mood="listening" />
                Still running. The kitten is listening out for the rest.
              </p>
            )}
          <CheckList checks={checks} remote={remote!} onError={onError} />
        </Fold>
      )}
    </>
  );
}

/** How often the current pull request's checks are read: while some run, and otherwise. */
const RUNNING = 15_000;
const SETTLED = 60_000;

/** The checks of the pull request being worked on, kept up to date while the app is in view. */
export function useLiveChecks(remote: Remote, sha: string | undefined) {
  const key = remote && sha ? `${remote.owner}/${remote.repo}@${sha}` : '';
  const [value, setValue] = useState<{ key: string; checks: Check[] } | null>(null);
  const [round, setRound] = useState(0);
  const checks = value?.key === key ? value.checks : null;
  useEffect(() => {
    if (!remote || !sha) return;
    let current = true;
    void loadChecks(remote.owner, remote.repo, sha, RUNNING - 1000)
      .then((checks) => current && setValue({ key, checks }))
      // A failed read keeps the last known state.
      .catch(() => undefined);
    return () => {
      current = false;
    };
    // `remote` is re-created by parents; the key compares its parts.
  }, [key, round]);
  const running = !!checks?.some((check) => check.state === 'pending');
  useEffect(() => {
    if (!key) return;
    const timer = setInterval(
      () => {
        if (!document.hidden) setRound((value) => value + 1);
      },
      running ? RUNNING : SETTLED,
    );
    return () => clearInterval(timer);
  }, [key, running]);
  /** Show these runs as started again; GitHub takes a moment to report it. */
  const restarted = useCallback(
    (again: (check: Check) => boolean) => {
      cache.delete(key);
      setValue((value) =>
        value?.key === key
          ? {
              key,
              checks: value.checks.map((check) =>
                again(check)
                  ? { ...check, state: 'pending', started_at: null, completed_at: null }
                  : check,
              ),
            }
          : value,
      );
    },
    [key],
  );
  return { checks, restarted };
}

/** A commit's overall CI state as a small icon and count; nothing without checks. */
export function ChecksBadge({ remote, sha }: { remote: Remote; sha: string | undefined }) {
  const checks = useChecks(remote, sha);
  const state = checks && checksSummary(checks);
  if (!checks || !state || state === 'neutral' || state === 'skipped') return null;
  const passed = checks.filter((check) => check.state === 'success').length;
  const label =
    state === 'failure'
      ? `Checks failing: ${checks.filter((check) => check.state === 'failure').length} of ${checks.length}`
      : state === 'pending'
        ? `Checks in progress: ${passed} of ${checks.length} passed`
        : `All ${checks.length} checks passed`;
  return (
    <span className={`checks-badge ${state}`} role="img" aria-label={label} data-tooltip={label}>
      <CheckIcon state={state} size={12} />
      {passed}/{checks.length}
    </span>
  );
}
