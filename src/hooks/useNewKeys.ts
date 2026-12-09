import { useLayoutEffect, useRef } from 'react';

const NONE: ReadonlySet<string> = new Set();

/**
 * The keys of a list that arrived while it was on show, such as a comment just posted:
 * never those of its first load, nor of another `scope`, such as another issue. Pass
 * null while the list is loading.
 */
export function useNewKeys(keys: readonly string[] | null | undefined, scope: string) {
  const known = useRef<{ scope: string; keys: ReadonlySet<string> | null }>({ scope, keys: null });
  const seen = known.current.scope === scope ? known.current.keys : null;
  // Worked out while rendering, so the new items mount knowing they are new.
  const fresh = seen && keys ? new Set(keys.filter((key) => !seen.has(key))) : NONE;
  useLayoutEffect(() => {
    if (keys) known.current = { scope, keys: new Set(keys) };
    else if (known.current.scope !== scope) known.current = { scope, keys: null };
  }, [keys, scope]);
  return fresh;
}
