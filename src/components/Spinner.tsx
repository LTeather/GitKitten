import { useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { useBrief } from '../hooks/useBrief';

/** The app's one progress indicator: the rotating arrows also used by Fetch. */
export function Spinner({ size = 14 }: { size?: number }) {
  return <RefreshCw size={size} className="spinning" aria-hidden="true" />;
}

/** One turn of `.spinning`, the least a refresh shows even when it is instant. */
const ONE_TURN = 1200;

/**
 * A refresh button's arrows: they turn while `busy`, and for at least one full
 * turn, so a refresh that finishes at once still shows it happened.
 */
export function RefreshIcon({ size = 14, busy }: { size?: number; busy: boolean }) {
  const [held, setHeld] = useBrief(false, ONE_TURN);
  useEffect(() => {
    if (busy) setHeld(true);
  }, [busy, setHeld]);
  return (
    <RefreshCw size={size} className={busy || held ? 'spinning' : undefined} aria-hidden="true" />
  );
}
