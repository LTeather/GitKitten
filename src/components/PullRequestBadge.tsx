import { useState } from 'react';
import { ExternalLink, GitPullRequest, RotateCw } from 'lucide-react';
import { api } from '../api';
import { checkRuns, checksSummary, type Check } from '../github';
import type { BranchPull } from '../hooks/useBranchPull';
import { errorMessage } from '../types';
import { CheckList } from './CheckList';
import { stateIcons, useLiveChecks } from './ChecksBadge';
import { Spinner } from './Spinner';

const titles = {
  success: 'All checks have passed',
  failure: 'Some checks were not successful',
  pending: "Some checks haven't completed yet",
};
const words: [Check['state'], string][] = [
  ['failure', 'failed'],
  ['pending', 'in progress'],
  ['success', 'successful'],
  ['neutral', 'neutral'],
  ['skipped', 'skipped'],
];

/** The current branch's pull request and how its checks are doing; opens a list of them. */
export function PullRequestBadge({
  pr,
  remote,
  sha,
  onShow,
  onError,
}: BranchPull & {
  /** Show the pull request in the GitHub panel. */
  onShow: () => void;
  onError: (message: string) => void;
}) {
  const { checks, restarted } = useLiveChecks(remote, sha);
  const [starting, setStarting] = useState(false);
  const summary = checks && checksSummary(checks);
  // Neutral and skipped checks hold nothing up.
  const state = summary === 'neutral' || summary === 'skipped' ? 'success' : summary;
  const Icon = state && stateIcons[state];
  const title = state ? titles[state] : checks ? 'No checks' : 'Loading checks…';
  const counts = words
    .map(([state, word]) => [checks?.filter((check) => check.state === state).length, word])
    .filter(([count]) => count)
    .map(([count, word]) => `${count} ${word}`)
    .join(', ');

  // GitHub starts finished runs again: the failed jobs of those that failed, else all.
  const runs = checkRuns(checks ?? []);
  const finished = runs.filter((run) => !run.running);
  const failed = finished.filter((run) => run.failed);
  const again = failed.length ? failed : finished;
  async function rerun() {
    setStarting(true);
    try {
      for (const { id } of again) {
        await api.githubRun(remote.owner, remote.repo, {
          action: failed.length ? 'rerun_failed' : 'rerun',
          run: id,
        });
        restarted(
          (check) =>
            checkRuns([check])[0]?.id === id && (!failed.length || check.state === 'failure'),
        );
      }
    } catch (error) {
      onError(errorMessage(error));
    } finally {
      setStarting(false);
    }
  }

  return (
    <details className="pull-badge">
      <summary
        aria-label={`Pull request #${pr.number}: ${title}`}
        data-tooltip={`${pr.title}\n${title}`}
      >
        #{pr.number}
        {Icon && <Icon size={13} className={`pull-state ${state}`} aria-hidden="true" />}
      </summary>
      <div className="menu-popover pull-popover">
        <div className="pull-checks-heading">
          {Icon && <Icon size={24} className={`pull-state ${state}`} aria-hidden="true" />}
          <div role="status">
            <strong>{title}</strong>
            {counts && <small>{counts}</small>}
          </div>
          {!!runs.length && (
            <button
              className="keeps-menu-open"
              disabled={starting || !again.length}
              onClick={() => void rerun()}
            >
              {starting ? <Spinner size={13} /> : <RotateCw size={13} />}
              {failed.length ? 'Re-run failed' : 'Re-run checks'}
            </button>
          )}
        </div>
        {!!checks?.length && <CheckList checks={checks} remote={remote} onError={onError} />}
        <div className="pull-links">
          <button onClick={onShow} data-tooltip={pr.title} data-tooltip-clipped="">
            <GitPullRequest size={14} />
            <span>{pr.title}</span>
          </button>
          <button
            aria-label="Open pull request on GitHub"
            data-tooltip="Open on GitHub"
            onClick={() =>
              void api.openUrl(pr.html_url).catch((error) => onError(errorMessage(error)))
            }
          >
            <ExternalLink size={14} />
          </button>
        </div>
      </div>
    </details>
  );
}
