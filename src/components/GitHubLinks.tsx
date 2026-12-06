import { useEffect, useState } from 'react';
import { api, type GitHubLinkState } from '../api';
import { errorMessage } from '../types';

/** Whether github.com's "Open with GitHub Desktop" opens GitKitten instead. */
export function GitHubLinks({ onError }: { onError: (message: string) => void }) {
  const [links, setLinks] = useState<GitHubLinkState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api
      .githubLinks()
      .then(setLinks)
      // The rest of Settings works without this choice.
      .catch(() => undefined);
  }, []);
  if (!links?.supported) return null;
  return (
    <label className="appearance-row notification-row">
      <span>
        <span className="appearance-label">Open GitHub Desktop links</span>
        <small>
          “Open with GitHub Desktop” on GitHub opens GitKitten. To undo, turn this off and start
          GitHub Desktop.
        </small>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        aria-label="Open GitHub Desktop links"
        checked={links.enabled}
        disabled={busy}
        onChange={(event) => {
          const enabled = event.target.checked;
          setBusy(true);
          void api
            .saveGitHubLinks(enabled)
            .then(() => setLinks({ ...links, enabled }))
            .catch((error) => onError(errorMessage(error)))
            .finally(() => setBusy(false));
        }}
      />
    </label>
  );
}
