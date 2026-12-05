import { ArrowDown, ArrowUp, GitBranch, LoaderCircle } from 'lucide-react';
import { UpdateFooter } from './AppUpdates';
import type { Snapshot } from '../types';

/** Persistent app status, outside the history/diff view that changes above it. */
export function StatusBar({ snapshot, busy }: { snapshot: Snapshot | null; busy: string }) {
  return (
    <footer className="status-bar">
      <span>
        {busy ? (
          <>
            <LoaderCircle className="spinning" size={12} />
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
