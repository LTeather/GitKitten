import { RefreshCw } from 'lucide-react';

/** The app's one progress indicator: the rotating arrows also used by Fetch. */
export function Spinner({ size = 14 }: { size?: number }) {
  return <RefreshCw size={size} className="spinning" aria-hidden="true" />;
}
