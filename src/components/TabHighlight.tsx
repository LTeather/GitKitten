import { useLayoutEffect, useRef, useState } from 'react';

/**
 * The active tab's background, as the first child of a `.tab-bar`. `active` changes
 * with the selected tab. Tabs may wrap, so their position is measured.
 */
export function TabHighlight({ active }: { active: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; width: number; height: number }>();
  useLayoutEffect(() => {
    const bar = marker.current?.parentElement;
    const tab = bar?.querySelector<HTMLElement>(':scope > button.active');
    if (!bar || !tab) return setBox(undefined);
    const measure = () =>
      setBox({
        x: tab.offsetLeft,
        y: tab.offsetTop,
        width: tab.offsetWidth,
        height: tab.offsetHeight,
      });
    measure();
    const observer = new ResizeObserver(measure);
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
          transform: `translate(${box.x}px, ${box.y}px)`,
        }
      }
    />
  );
}
