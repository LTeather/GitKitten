import { useLayoutEffect, useRef } from 'react';
import { RefreshCw } from 'lucide-react';
import { play } from '../motion';

/** The app's one progress indicator: the rotating arrows also used by Fetch. */
export function Spinner({ size = 14 }: { size?: number }) {
  return <RefreshCw size={size} className="spinning" aria-hidden="true" />;
}

/** How far round `.spinning` has turned the icon, in degrees from 0 to 360. */
function turned(node: Element) {
  const transform = getComputedStyle(node).transform;
  if (!transform || transform === 'none') return 0;
  const [a, b] = new DOMMatrixReadOnly(transform).toFloat64Array();
  return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
}

/**
 * A refresh button's arrows: they turn while `busy`. When it ends they stop at once,
 * easing on only to the next half turn, where the two arrows look as they do at rest.
 */
export function RefreshIcon({ size = 14, busy }: { size?: number; busy: boolean }) {
  const icon = useRef<SVGSVGElement>(null);
  const was = useRef(busy);
  const stopAt = useRef<number | null>(null);
  // Read while the page still shows it turning: the class goes when this renders.
  if (was.current && !busy && icon.current) stopAt.current = turned(icon.current);
  useLayoutEffect(() => {
    const from = stopAt.current;
    was.current = busy;
    stopAt.current = null;
    if (busy || from === null || !icon.current) return;
    const to = Math.ceil(from / 180) * 180;
    if (to - from < 1) return;
    // At most a little under half a turn's time, never a full turn.
    play(
      icon.current,
      [{ transform: `rotate(${from}deg)` }, { transform: `rotate(${to}deg)` }],
      Math.min(450, Math.max(120, (to - from) * 5)),
    );
  }, [busy]);
  return (
    <RefreshCw
      ref={icon}
      size={size}
      className={busy ? 'spinning' : undefined}
      aria-hidden="true"
    />
  );
}
