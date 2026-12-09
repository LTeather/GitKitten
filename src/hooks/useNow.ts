import { useEffect, useState } from 'react';

/**
 * The time, updated every second while `active`, so running timers count up. It stops
 * ticking when nothing is running, and while the window is hidden.
 */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}
