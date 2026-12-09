import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Templates } from '../types';

const NONE: Templates = { pull: [], issue: [], commit: null };

/**
 * The repository's pull request, issue and commit templates, read again when
 * `version` changes (such as after a commit). Templates are a convenience, so a
 * failure to read them leaves the lists empty.
 */
export function useTemplates(path: string | null | undefined, version: unknown = null) {
  const [templates, setTemplates] = useState<{ path: string; found: Templates } | null>(null);
  useEffect(() => {
    if (!path) return;
    let current = true;
    void api
      .templates(path)
      .catch(() => NONE)
      .then((found) => current && setTemplates({ path, found }));
    return () => {
      current = false;
    };
  }, [path, version]);
  // Another repository's templates never show while this one's are read.
  return templates && templates.path === path ? templates.found : NONE;
}
