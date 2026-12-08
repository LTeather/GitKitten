import { useLayoutEffect, useRef } from 'react';
import { MOTION_SLOW, play } from '../motion';

const rows = (list: HTMLElement) => list.querySelectorAll<HTMLElement>('[data-slide]');

/**
 * Slides the rows of the list with `ref` to their new places when `order` changes, even
 * into another group. Each moving row names itself with `data-slide`. Nothing moves when
 * `scope` changes too, as for another repository.
 */
export function useSlide<T extends HTMLElement>(order: string, scope = '') {
  const ref = useRef<T>(null);
  const shown = useRef({ order, scope });
  const before = useRef(new Map<string, number>());
  // While the new order renders, the page still has the old one.
  if (shown.current.order !== order && ref.current) {
    before.current = new Map(
      [...rows(ref.current)].map((row) => [row.dataset.slide!, row.getBoundingClientRect().top]),
    );
  }
  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = { order, scope };
    if (was.order === order || was.scope !== scope || !ref.current) return;
    const moves = [...rows(ref.current)].flatMap((row) => {
      const from = before.current.get(row.dataset.slide!);
      if (from === undefined) return [];
      row
        .getAnimations()
        .filter((animation) => animation.id === 'slide')
        .forEach((animation) => animation.cancel());
      const to = row.getBoundingClientRect().top;
      // Long lists: leave rows alone that are out of sight before and after.
      const seen = [from, to].some((top) => top > -100 && top < innerHeight);
      return seen && from !== to ? [{ row, shift: from - to }] : [];
    });
    for (const { row, shift } of moves) {
      // Not `transform`, which a row's own animations use.
      const animation = play(
        row,
        [{ translate: `0 ${shift}px` }, { translate: '0 0' }],
        MOTION_SLOW,
      );
      if (animation) animation.id = 'slide';
    }
  }, [order, scope]);
  return ref;
}
