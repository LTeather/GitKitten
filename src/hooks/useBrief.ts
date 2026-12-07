import { useEffect, useState } from 'react';

/** State that returns to `empty` by itself, for feedback shown for a moment. */
export function useBrief<T>(empty: T, duration: number) {
  const [value, setValue] = useState(empty);
  useEffect(() => {
    if (value === empty) return;
    const timer = setTimeout(() => setValue(empty), duration);
    return () => clearTimeout(timer);
  }, [value, empty, duration]);
  return [value, setValue] as const;
}
