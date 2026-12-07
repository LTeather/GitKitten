import { ArrowDown, ArrowUp } from 'lucide-react';
import { countsLabel } from '../sync';

/** Commits to pull (↓) and push (↑), as GitHub Desktop shows them; nothing when in sync. */
export function SyncCounts({ ahead, behind }: { ahead: number; behind: number }) {
  if (!ahead && !behind) return null;
  const label = countsLabel(ahead, behind);
  // Keyed by value, so a changed number animates in on the sync button.
  return (
    <span className="sync-counts" role="img" aria-label={label} data-tooltip={label}>
      {behind > 0 && (
        <span>
          <b key={behind}>{behind}</b>
          <ArrowDown size={12} aria-hidden />
        </span>
      )}
      {ahead > 0 && (
        <span>
          <b key={ahead}>{ahead}</b>
          <ArrowUp size={12} aria-hidden />
        </span>
      )}
    </span>
  );
}
