import { ArrowDown, ArrowUp, GitBranch } from 'lucide-react';
import { UpdateFooter } from './AppUpdates';
import type { Snapshot } from '../types';
import { Spinner } from './Spinner';

/** Persistent app status, outside the history/diff view that changes above it. */
export function StatusBar({
  snapshot,
  busy,
  sandbox = false,
}: {
  snapshot: Snapshot | null;
  busy: string;
  /** Git and GitHub are simulated, outside the desktop app. */
  sandbox?: boolean;
}) {
  return (
    <footer className="status-bar">
      <span>
        {sandbox && (
          <span
            className="demo-badge"
            data-tooltip="Git and GitHub are simulated in this browser tab. Nothing reaches your files or the network. Reload to start over."
          >
            BROWSER SANDBOX
          </span>
        )}
        {busy ? (
          <>
            <Spinner size={12} />
            {busy}…
          </>
        ) : null}
      </span>
      <span>
        {snapshot && (
          <>
            <span
              className="status-item"
              tabIndex={0}
              data-tooltip={`Current branch: ${snapshot.branch}${snapshot.upstream ? ` · Tracking ${snapshot.upstream}` : ' · No upstream branch'}`}
            >
              <GitBranch size={12} />
              {snapshot.branch}
            </span>
            <span className="status-separator">|</span>
            <span
              className="status-item status-counts"
              tabIndex={0}
              aria-label={`${snapshot.ahead} commits ahead, ${snapshot.behind} commits behind`}
              data-tooltip={`${snapshot.ahead} commits ahead and ${snapshot.behind} commits behind the upstream branch`}
            >
              <span className="status-count">
                <ArrowUp size={11} aria-hidden="true" />
                {snapshot.ahead}
              </span>
              <span className="status-count">
                <ArrowDown size={11} aria-hidden="true" />
                {snapshot.behind}
              </span>
            </span>
          </>
        )}
        <UpdateFooter busy={!!busy} />
        <span className="status-separator">|</span>
        <span tabIndex={0} data-tooltip={`GitKitten version ${__APP_VERSION__}`}>
          GitKitten {__APP_VERSION__}
        </span>
      </span>
    </footer>
  );
}
