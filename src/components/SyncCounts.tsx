import { ArrowDown, ArrowUp } from 'lucide-react';
import { countsLabel } from '../sync';

/**
 * Commits to pull (↓) and push (↑), as GitHub Desktop shows them; nothing when in sync.
 * Tags waiting for the next push count towards ↑.
 */
export function SyncCounts({
  ahead,
  behind,
  tags = 0,
}: {
  ahead: number;
  behind: number;
  tags?: number;
}) {
  const outgoing = ahead + tags;
  if (!outgoing && !behind) return null;
  const label = countsLabel(ahead, behind, tags);
  // Keyed by value, so a changed number animates in on the sync button.
  return (
    <span className="sync-counts" role="img" aria-label={label} data-tooltip={label}>
      {behind > 0 && (
        <span>
          <b key={behind}>{behind}</b>
          <ArrowDown size={12} aria-hidden />
        </span>
      )}
      {outgoing > 0 && (
        <span>
          <b key={outgoing}>{outgoing}</b>
          <ArrowUp size={12} aria-hidden />
        </span>
      )}
    </span>
  );
}

/** Marks a repository with uncommitted changes, beside its counts. */
export function ChangesDot() {
  return (
    <span
      className="changes-dot"
      role="img"
      aria-label="Uncommitted changes"
      data-tooltip="Uncommitted changes"
    />
  );
}
