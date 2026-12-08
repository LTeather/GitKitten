import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { changeLines, exclusionRequest, type LineExclusions } from '../diff';
import { isConflicted, type FileChange, type Mutation } from '../types';

const EMPTY: FileChange[] = [];

export type HunkState = 'all' | 'some' | 'none';

/**
 * Which files, and which hunks and lines within them, the next commit includes.
 * Shared by the changes list and the diff viewer. New files, and files whose
 * conflicts were just resolved, start selected; a
 * file with excluded lines is committed in part. Per file, `excluded` maps a
 * hunk's exact text to the positions of its change lines left out; a hunk with
 * every change line listed is left out entirely.
 */
export function useCommitSelection(files: FileChange[] = EMPTY, root = '') {
  const initial = () =>
    new Set(files.filter((file) => !isConflicted(file)).map((file) => file.path));
  const [selected, setSelected] = useState(initial);
  const [excluded, setExcluded] = useState<Record<string, LineExclusions>>({});
  const conflictedPaths = (list: FileChange[]) =>
    new Set(list.filter(isConflicted).map((file) => file.path));
  const known = useRef({
    root,
    paths: new Set(files.map((file) => file.path)),
    conflicted: conflictedPaths(files),
  });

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
                (!sameRoot ||
                  current.has(file.path) ||
                  !previous.paths.has(file.path) ||
                  // A conflict just resolved is ready to commit.
                  previous.conflicted.has(file.path)),
            )
            .map((file) => file.path),
        ),
    );
    setExcluded((current) => {
      if (!sameRoot) return {};
      const next = Object.fromEntries(Object.entries(current).filter(([path]) => paths.has(path)));
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
    known.current = { root, paths, conflicted: conflictedPaths(files) };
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

  /**
   * Change a file's line exclusions, then settle the file's checkbox: a file
   * with nothing left to commit is unselected, otherwise it is selected (in part
   * when anything is excluded). An unselected file starts with everything out.
   */
  const update = useCallback(
    (path: string, hunks: string[], change: (lines: LineExclusions) => void) => {
      const wasSelected = selected.has(path);
      const lines: LineExclusions = {};
      for (const hunk of hunks) {
        const all = changeLines(hunk);
        const known = new Set(all);
        const current = wasSelected ? (excluded[path]?.[hunk] ?? []) : all;
        lines[hunk] = current.filter((offset) => known.has(offset));
      }
      change(lines);
      for (const hunk of Object.keys(lines)) if (!lines[hunk].length) delete lines[hunk];
      const nothingLeft = hunks.every(
        (hunk) => (lines[hunk]?.length ?? 0) >= changeLines(hunk).length,
      );
      if (nothingLeft === wasSelected)
        setSelected((set) => {
          const next = new Set(set);
          if (nothingLeft) next.delete(path);
          else next.add(path);
          return next;
        });
      setExcluded(({ [path]: _, ...rest }) =>
        !nothingLeft && Object.keys(lines).length ? { ...rest, [path]: lines } : rest,
      );
    },
    [selected, excluded],
  );

  /** How much of a hunk is in the commit. */
  const hunkState = useCallback(
    (path: string, hunk: string): HunkState => {
      if (!selected.has(path)) return 'none';
      const out = excluded[path]?.[hunk]?.length ?? 0;
      return out === 0 ? 'all' : out >= changeLines(hunk).length ? 'none' : 'some';
    },
    [selected, excluded],
  );

  // The same lines as sets, made when first asked about: a hunk can have thousands.
  const excludedSets = useMemo(() => new Map<number[], Set<number>>(), [excluded]);
  const isLineIncluded = useCallback(
    (path: string, hunk: string, line: number) => {
      if (!selected.has(path)) return false;
      const lines = excluded[path]?.[hunk];
      if (!lines) return true;
      let set = excludedSets.get(lines);
      if (!set) excludedSets.set(lines, (set = new Set(lines)));
      return !set.has(line);
    },
    [selected, excluded, excludedSets],
  );

  /** Include a hunk entirely, or leave it out when any of it is included. */
  const toggleHunk = useCallback(
    (path: string, hunk: string, hunks: string[]) => {
      const include = hunkState(path, hunk) === 'none';
      update(path, hunks, (lines) => {
        lines[hunk] = include ? [] : changeLines(hunk);
      });
    },
    [hunkState, update],
  );

  /** Include or leave out some change lines; `lines` maps hunk text to positions. */
  const setLines = useCallback(
    (path: string, hunks: string[], chosen: LineExclusions, include: boolean) => {
      update(path, hunks, (lines) => {
        for (const [hunk, offsets] of Object.entries(chosen)) {
          const current = new Set(lines[hunk] ?? []);
          offsets.forEach((offset) => (include ? current.delete(offset) : current.add(offset)));
          lines[hunk] = [...current];
        }
      });
    },
    [update],
  );

  /**
   * Called with a file's fresh hunks. If a hunk the user chose lines from has
   * changed, leave the whole file out rather than risk committing it.
   */
  const prune = useCallback(
    (path: string, hunks: string[] | null) => {
      const list = excluded[path];
      if (!list || Object.keys(list).every((hunk) => hunks?.includes(hunk))) return;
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
    (path: string) => selected.has(path) && !!Object.keys(excluded[path] ?? {}).length,
    [selected, excluded],
  );

  return {
    selected,
    excluded,
    toggle,
    setMany,
    toggleHunk,
    setLines,
    hunkState,
    isLineIncluded,
    prune,
    isPartial,
  };
}

export type CommitSelection = ReturnType<typeof useCommitSelection>;

/** The chosen files, and what to leave out of partly chosen ones, for a request. */
export function chosenChanges(
  files: FileChange[],
  selection: Pick<CommitSelection, 'selected' | 'excluded' | 'isPartial'>,
): Pick<Mutation, 'hunks'> & { paths: string[] } {
  const paths = files.map((file) => file.path).filter((path) => selection.selected.has(path));
  const hunks = paths
    .filter(selection.isPartial)
    .map((path) => exclusionRequest(path, selection.excluded[path]));
  return { paths, ...(hunks.length ? { hunks } : {}) };
}
