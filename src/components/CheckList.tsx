import { ExternalLink } from 'lucide-react';
import { api } from '../api';
import type { Check, GitHubRemote } from '../github';
import { jobDuration } from '../issues';
import { errorMessage } from '../types';
import { useNow } from '../hooks/useNow';
import { CheckIcon } from './CheckIcon';

/** Links that open from the app must be on the repository's own GitHub server. */
const webOrigin = (remote: GitHubRemote) =>
  `${new URL(remote.webUrl ?? 'https://github.com/').origin}/`;

const labels = {
  success: 'Passed',
  failure: 'Failed',
  pending: 'In progress',
  neutral: 'Neutral',
  skipped: 'Skipped',
};

/** Every check of a commit, with a link to its details on GitHub. */
export function CheckList({
  checks,
  remote,
  onError,
}: {
  checks: Check[];
  remote: GitHubRemote;
  onError?: (message: string) => void;
}) {
  const now = useNow(checks.some((check) => check.state === 'pending' && !!check.started_at));
  return (
    <ul className="pr-checks" aria-label="Checks">
      {checks.map((check, index) => (
        <li key={`${check.name}-${index}`} className={check.state}>
          <CheckIcon state={check.state} size={13} label={labels[check.state]} />
          <span className="check-name">{check.name}</span>
          {jobDuration(check, now) && (
            <span className={`job-time${check.state === 'pending' ? ' live' : ''}`}>
              {jobDuration(check, now)}
            </span>
          )}
          {check.url?.startsWith(webOrigin(remote)) && (
            <button
              className="check-link"
              aria-label={`Details for ${check.name}`}
              data-tooltip="Open details on GitHub"
              onClick={() =>
                void api.openUrl(check.url!).catch((error) => onError?.(errorMessage(error)))
              }
            >
              <ExternalLink size={12} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
