import { CircleCheck, CircleDashed, CircleMinus, CircleX, ExternalLink } from 'lucide-react';
import { api } from '../api';
import type { Check, GitHubRemote } from '../github';
import { jobDuration } from '../issues';
import { errorMessage } from '../types';

/** Links that open from the app must be on the repository's own GitHub server. */
const webOrigin = (remote: GitHubRemote) =>
  `${new URL(remote.webUrl ?? 'https://github.com/').origin}/`;

function CheckIcon({ state }: { state: Check['state'] }) {
  const label = {
    success: 'Passed',
    failure: 'Failed',
    pending: 'In progress',
    neutral: 'Neutral',
    skipped: 'Skipped',
  }[state];
  const Icon =
    state === 'success'
      ? CircleCheck
      : state === 'failure'
        ? CircleX
        : state === 'pending'
          ? CircleDashed
          : CircleMinus;
  return <Icon size={13} role="img" aria-label={label} />;
}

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
  return (
    <ul className="pr-checks" aria-label="Checks">
      {checks.map((check, index) => (
        <li key={`${check.name}-${index}`} className={check.state}>
          <CheckIcon state={check.state} />
          <span className="check-name">{check.name}</span>
          {jobDuration(check) && <span className="job-time">{jobDuration(check)}</span>}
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
