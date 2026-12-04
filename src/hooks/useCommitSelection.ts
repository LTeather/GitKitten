import { useCallback, useEffect, useRef, useState } from 'react';
import { isConflicted, type FileChange } from '../types';

const EMPTY: FileChange[] = [];

/**
 * Which files, and which hunks within them, the next commit includes. Shared by
 * the changes list and the diff viewer. New files start selected; a file with
 * excluded hunks is committed in part.
 */
export function useCommitSelection(files: FileChange[] = EMPTY, root = '') {
  const initial = () =>
    new Set(files.filter((file) => !isConflicted(file)).map((file) => file.path));
  const [selected, setSelected] = useState(initial);
  const [excluded, setExcluded] = useState<Record<string, string[]>>({});
  const known = useRef({ root, paths: new Set(files.map((file) => file.path)) });

  useEffect(() => {
    const previous = known.current;
    const sameRoot = previous.root === root;
    const paths = new Set(files.map((file) => file.path));
    setSelected(
      (current) =>
        new Set(
          files
            .filter(
              (file) =>
                !isConflicted(file) &&
                (!sameRoot || current.has(file.path) || !previous.paths.has(file.path)),
            )
            .map((file) => file.path),
        ),
    );
    setExcluded((current) => {
      if (!sameRoot) return {};
      const next = Object.fromEntries(Object.entries(current).filter(([path]) => paths.has(path)));
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
    known.current = { root, paths };
  }, [files, root]);

  const toggle = useCallback((path: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
    setExcluded(({ [path]: _, ...rest }) => rest);
  }, []);

  const setMany = useCallback((paths: string[], include: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      paths.forEach((path) => (include ? next.add(path) : next.delete(path)));
      return next;
    });
    setExcluded((current) =>
      Object.fromEntries(Object.entries(current).filter(([path]) => !paths.includes(path))),
    );
  }, []);

  /** Include or leave out one hunk; `hunks` is the file's current list. */
  const toggleHunk = useCallback(
    (path: string, hunk: string, hunks: string[]) => {
      const wasSelected = selected.has(path);
      const current = wasSelected
        ? (excluded[path] || []).filter((item) => hunks.includes(item))
        : hunks;
      const nextExcluded = current.includes(hunk)
        ? current.filter((item) => item !== hunk)
        : [...current, hunk];
      const nowSelected = nextExcluded.length < hunks.length;
      if (nowSelected !== wasSelected)
        setSelected((set) => {
          const next = new Set(set);
          if (nowSelected) next.add(path);
          else next.delete(path);
          return next;
        });
      setExcluded(({ [path]: _, ...rest }) =>
        nowSelected && nextExcluded.length ? { ...rest, [path]: nextExcluded } : rest,
      );
    },
    [selected, excluded],
  );

  /**
   * Called with a file's fresh hunks. If a hunk the user left out has changed,
   * leave the whole file out rather than risk committing it; they choose again.
   */
  const prune = useCallback(
    (path: string, hunks: string[] | null) => {
      const list = excluded[path];
      if (!list || list.every((hunk) => hunks?.includes(hunk))) return;
      setExcluded(({ [path]: _, ...rest }) => rest);
      setSelected((current) => {
        const next = new Set(current);
        next.delete(path);
        return next;
      });
    },
    [excluded],
  );

  const isPartial = useCallback(
    (path: string) => selected.has(path) && !!excluded[path]?.length,
    [selected, excluded],
  );

  return { selected, excluded, toggle, setMany, toggleHunk, prune, isPartial };
}

export type CommitSelection = ReturnType<typeof useCommitSelection>;
