import { useLayoutEffect, useRef, type RefObject } from 'react';
import { play, reducedMotion, MOTION_SLOW } from '../motion';
import type { Commit, Reference } from '../types';

/** Rows further than this from their old place appear there at once. */
const FURTHEST = 12;
/** A commit's author and time, which rebasing keeps and its ID does not. */
const identity = (commit: Commit) => `${commit.author}\0${commit.email}\0${commit.date}`;

interface Before {
  view: string | undefined;
  commits: Commit[];
  references: Reference[];
  /** Where each branch or tag label was on screen, by the ref it stands for. */
  labels: Map<string, DOMRect>;
}

/**
 * Moves the history when it changes in place: rows slide to their new places, as after
 * rebasing or resetting, a branch's label slides to the commit it moved to, and new
 * labels, or the one of a branch just checked out, pop in. Rows render with `data-oid`,
 * labels with `data-ref`, the name of the ref they stand for. Another view moves nothing.
 */
export function useGraphMotion(
  scroll: RefObject<HTMLElement | null>,
  rowHeight: number,
  commits: Commit[],
  references: Reference[],
  view: string | undefined,
) {
  const before = useRef<Before>({ view, commits, references, labels: new Map() });
  const changed = before.current.commits !== commits || before.current.references !== references;
  // While the new history renders, the page still shows the old one.
  if (changed && scroll.current && !reducedMotion()) {
    before.current.labels = new Map(
      [...scroll.current.querySelectorAll<HTMLElement>('.ref-label[data-ref]')].map((label) => [
        label.dataset.ref!,
        label.getBoundingClientRect(),
      ]),
    );
  }
  useLayoutEffect(() => {
    const was = before.current;
    before.current = { view, commits, references, labels: new Map() };
    const node = scroll.current;
    if (
      !node ||
      reducedMotion() ||
      was.view !== view ||
      !was.commits.length ||
      (was.commits === commits && was.references === references)
    )
      return;

    // Rows: by commit ID, or for rewritten commits by author and time.
    const shifts = new Map<string, number>();
    if (was.commits !== commits) {
      const byOid = new Map(was.commits.map((commit, index) => [commit.oid, index]));
      const kept = new Set(commits.map((commit) => commit.oid));
      const byIdentity = new Map(
        was.commits.flatMap((commit, index) =>
          kept.has(commit.oid) ? [] : [[identity(commit), index] as const],
        ),
      );
      const index = new Map(commits.map((commit, at) => [commit.oid, at]));
      for (const row of node.querySelectorAll<HTMLElement>('.commit-row[data-oid]')) {
        const oid = row.dataset.oid!;
        const at = index.get(oid);
        const commit = at === undefined ? undefined : commits[at];
        if (!commit || at === undefined) continue;
        const from = byOid.get(oid) ?? byIdentity.get(identity(commit));
        if (from === undefined || from === at || Math.abs(from - at) > FURTHEST) continue;
        const shift = (from - at) * rowHeight;
        shifts.set(oid, shift);
        play(row, [{ translate: `0 ${shift}px` }, { translate: '0 0' }], MOTION_SLOW);
      }
    }

    // Labels: slide from where they were, pop in when new or just checked out.
    const names = new Set(was.references.map((ref) => ref.name));
    const current = was.references.find((ref) => ref.current)?.name;
    for (const label of node.querySelectorAll<HTMLElement>('.ref-label[data-ref]')) {
      const name = label.dataset.ref!;
      const old = was.labels.get(name);
      const fresh = !names.has(name);
      const checkedOut =
        label.classList.contains('current') && current !== undefined && current !== name;
      if (fresh || checkedOut) {
        play(label, [{ scale: '0.4', opacity: 0 }, { scale: '1.12', offset: 0.6 }, {}], 420);
        continue;
      }
      if (!old) continue;
      const now = label.getBoundingClientRect();
      const row = label.closest<HTMLElement>('.commit-row');
      const dx = old.left - now.left;
      const dy = old.top - now.top - (shifts.get(row?.dataset.oid ?? '') ?? 0);
      if (!row || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) continue;
      const slide = play(
        label,
        [{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }],
        Math.min(600, MOTION_SLOW + Math.abs(dy) / 4),
      );
      if (!slide) continue;
      // Its row goes above the rows the label passes over.
      row.style.zIndex = '2';
      slide.onfinish = slide.oncancel = () => (row.style.zIndex = '');
    }
  }, [scroll, rowHeight, commits, references, view]);
}
