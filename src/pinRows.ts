import { flushSync } from 'react-dom';
import type { KeyboardEvent, PointerEvent } from 'react';

/** How far the pointer travels before a press on a row becomes a drag. */
const THRESHOLD = 5;

/**
 * Lets a pinned row, named by `data-slide`, move among its siblings by dragging or with
 * Alt+Up/Down. Pointer events, since Tauri's folder drop takes over native drags on Windows.
 */
export function pinRow(move: (name: string, target: string) => void) {
  const siblings = (row: HTMLElement) =>
    [...row.parentElement!.children].filter(
      (item): item is HTMLElement =>
        item instanceof HTMLElement && item.classList.contains(row.classList[0]),
    );
  const moveTo = (row: HTMLElement, target?: HTMLElement) => {
    if (target && target !== row) flushSync(() => move(row.dataset.slide!, target.dataset.slide!));
  };
  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0 || (event.target as Element).closest('.pin-toggle')) return;
      const row = event.currentTarget;
      const start = event.clientY;
      const ended = new AbortController();
      const { signal } = ended;
      const end = () => {
        ended.abort();
        delete row.dataset.moving;
      };
      const drag = ({ clientY, buttons }: globalThis.PointerEvent) => {
        // Released outside the window, or the menu closed.
        if (!buttons || !row.offsetParent) return end();
        if (row.dataset.moving === undefined && Math.abs(clientY - start) < THRESHOLD) return;
        row.dataset.moving = '';
        // Offsets, unlike rectangles, ignore rows still sliding into place.
        const group = row.parentElement!;
        const y = clientY - group.getBoundingClientRect().top + group.offsetTop;
        const rows = siblings(row);
        moveTo(row, rows.find((item) => y < item.offsetTop + item.offsetHeight) ?? rows.at(-1));
      };
      const drop = () => {
        if (row.dataset.moving !== undefined) {
          // The click that ends a drag must not open the row.
          const swallow = (click: MouseEvent) => {
            click.preventDefault();
            click.stopPropagation();
          };
          window.addEventListener('click', swallow, { capture: true, once: true });
          setTimeout(() => window.removeEventListener('click', swallow, true));
        }
        end();
      };
      window.addEventListener('pointermove', drag, { signal });
      window.addEventListener('pointerup', drop, { signal });
      window.addEventListener('pointercancel', end, { signal });
    },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const focused = event.target as HTMLElement;
      const rows = siblings(event.currentTarget);
      const step = event.key === 'ArrowUp' ? -1 : 1;
      moveTo(event.currentTarget, rows[rows.indexOf(event.currentTarget) + step]);
      // Moving the row in the page can drop its focus.
      focused.focus();
    },
  };
}
