import { useCallback, useRef } from 'react';

/**
 * The same function on every render, which calls the latest one. For handlers passed to a
 * memoized view; not for functions whose results it renders.
 */
export function useStableCallback<F extends ((...args: never[]) => unknown) | undefined>(
  callback: F,
): F {
  const latest = useRef(callback);
  latest.current = callback;
  const stable = useCallback((...args: never[]) => latest.current?.(...args), []);
  return (callback && stable) as F;
}
