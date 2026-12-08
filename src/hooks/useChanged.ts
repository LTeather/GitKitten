import { useLayoutEffect, useRef } from 'react';
import { useBrief } from './useBrief';

/** True for a moment after `value` changes in a way that is `worth` showing, never at first. */
export function useChanged<T>(
  value: T,
  worth: (before: T, now: T) => boolean,
  duration: number,
): boolean {
  const before = useRef(value);
  const [changed, setChanged] = useBrief(false, duration);
  // Before the first paint with the new value, so nothing shows without its animation.
  useLayoutEffect(() => {
    const was = before.current;
    if (was === value) return;
    before.current = value;
    setChanged(worth(was, value));
  }, [value, setChanged]);
  return changed;
}
