import { useLayoutEffect, useRef, useState } from 'react';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Whether it moved to another tab. */
  gliding: boolean;
}

/**
 * The active tab's background, as the first child of a `.tab-bar` or `.sidebar-tabs`. `active` changes
 * with the selected tab. Tabs may wrap, so their position is measured.
 */
export function TabHighlight({ active }: { active: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<Box>();
  useLayoutEffect(() => {
    const bar = marker.current?.parentElement;
    const tab = bar?.querySelector<HTMLElement>(
      ':scope > button:is(.active, [aria-selected="true"])',
    );
    if (!bar || !tab) return setBox(undefined);
    const measure = (gliding: boolean) =>
      setBox((box) => {
        const next = {
          x: tab.offsetLeft,
          y: tab.offsetTop,
          width: tab.offsetWidth,
          height: tab.offsetHeight,
        };
        const same =
          box && (['x', 'y', 'width', 'height'] as const).every((side) => box[side] === next[side]);
        return same ? box : { ...next, gliding };
      });
    measure(true);
    // A tab that changes size, as while a panel is resized, takes it along at once.
    const observer = new ResizeObserver(() => measure(false));
    observer.observe(bar);
    observer.observe(tab);
    return () => observer.disconnect();
  }, [active]);
  return (
    <span
      // Remounts once measured, so it starts on its tab rather than gliding in.
      key={box ? 'placed' : 'unplaced'}
      ref={marker}
      aria-hidden="true"
      className={box && 'tab-highlight'}
      hidden={!box}
      style={
        box && {
          width: box.width,
          height: box.height,
          transition: box.gliding ? undefined : 'none',
          transform: `translate(${box.x}px, ${box.y}px)`,
        }
      }
    />
  );
}
