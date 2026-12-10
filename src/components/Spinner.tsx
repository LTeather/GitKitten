import { RefreshCw } from 'lucide-react';

/** The app's one progress indicator: the rotating arrows also used by Fetch. */
export function Spinner({ size = 14 }: { size?: number }) {
  return <RefreshCw size={size} className="spinning" aria-hidden="true" />;
}

/** A refresh button's arrows, which turn only while `busy` and stop as soon as it ends. */
export function RefreshIcon({ size = 14, busy }: { size?: number; busy: boolean }) {
  return <RefreshCw size={size} className={busy ? 'spinning' : undefined} aria-hidden="true" />;
}
