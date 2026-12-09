import { useLayoutEffect, useRef, type RefObject } from 'react';
import { reducedMotion } from '../motion';

/** Where a row was, kept while the list renders without it. */
interface Seen {
  top: number;
  left: number;
  width: number;
  height: number;
  ghost: HTMLElement;
}
/** How rows leave and arrive, from their place among those that move. */
export interface Departure {
  leave?: (index: number) => { keyframes: Keyframe[]; duration: number; delay: number } | null;
  arrive?: (index: number) => { keyframes: Keyframe[]; duration: number; delay: number } | null;
}

/** Copying rows has a cost, and nobody follows hundreds of them anyway. */
const MOST_ROWS = 400;
const rows = (list: HTMLElement) => list.querySelectorAll<HTMLElement>(':scope > [data-slide]');

/**
 * Lets rows of the list in `ref` leave and arrive with an animation when `keys`
 * changes, as `how` decides from the change. The list needs `position: relative`. Rows name themselves with `data-slide`,
 * like those of `useSlide`, which closes the gaps. A row that has gone leaves a copy of
 * itself where it was, which plays its animation and is removed. Nothing moves when
 * `scope` changes too, as for another repository or filter.
 */
export function useDeparture(
  ref: RefObject<HTMLElement | null>,
  keys: readonly string[],
  scope: string,
  how: (before: readonly string[]) => Departure | null,
) {
  const shown = useRef({ keys, scope });
  const seen = useRef(new Map<string, Seen>());
  // While the new rows render, the page still has the old ones.
  if (shown.current.keys !== keys && ref.current && !reducedMotion()) {
    const list = ref.current;
    const all = rows(list);
    seen.current = new Map();
    if (all.length <= MOST_ROWS) {
      const box = list.getBoundingClientRect();
      for (const row of all) {
        const rect = row.getBoundingClientRect();
        // Only rows in sight are worth a copy.
        if (rect.bottom < box.top || rect.top > box.bottom) continue;
        seen.current.set(row.dataset.slide!, {
          top: rect.top - box.top - list.clientTop + list.scrollTop,
          left: rect.left - box.left - list.clientLeft + list.scrollLeft,
          width: rect.width,
          height: rect.height,
          ghost: row.cloneNode(true) as HTMLElement,
        });
      }
    }
  }
  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = { keys, scope };
    const before = seen.current;
    seen.current = new Map();
    const list = ref.current;
    if (was.keys === keys || was.scope !== scope || !list || reducedMotion()) return;
    const plan = how(was.keys);
    if (!plan) return;
    const now = new Set(keys);
    const old = new Set(was.keys);
    let index = 0;
    for (const [key, { top, left, width, height, ghost }] of before) {
      if (now.has(key)) continue;
      const step = plan.leave?.(index++);
      if (!step) continue;
      ghost.classList.add('departing');
      ghost.removeAttribute('data-slide');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.inert = true;
      Object.assign(ghost.style, {
        position: 'absolute',
        margin: '0',
        top: `${top}px`,
        left: `${left}px`,
        width: `${width}px`,
        height: `${height}px`,
      });
      list.append(ghost);
      const animation = ghost.animate(step.keyframes, {
        duration: step.duration,
        delay: step.delay,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        fill: 'both',
      });
      animation.onfinish = animation.oncancel = () => ghost.remove();
    }
    if (!plan.arrive) return;
    let arriving = 0;
    for (const row of rows(list)) {
      if (old.has(row.dataset.slide!)) continue;
      const step = plan.arrive(arriving++);
      if (!step) break;
      row.animate(step.keyframes, {
        duration: step.duration,
        delay: step.delay,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        fill: 'backwards',
      });
    }
    // `how` reads the latest values when the keys change, so it is not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, scope]);
}
