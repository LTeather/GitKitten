import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { play } from '../motion';

/**
 * Unfolds and folds away the element with `ref` when `open` changes; give it the
 * `fold` class. Returns whether its content is still shown, which outlasts `open` until it
 * has folded away. Heights are measured, as not every webview can animate to `auto`.
 */
export function useFold<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  const [shown, setShown] = useState(open);
  const previous = useRef(open);
  const running = useRef<Animation | null>(null);
  if (open && !shown) setShown(true);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || previous.current === open) return;
    previous.current = open;
    // Reversing part-way continues from where it is.
    const from =
      running.current || !open
        ? { height: `${node.offsetHeight}px`, opacity: getComputedStyle(node).opacity }
        : { height: '0px', opacity: '0' };
    running.current?.cancel();
    const to = open
      ? { height: `${node.offsetHeight}px`, opacity: '1' }
      : { height: '0px', opacity: '0' };
    const animation = play(node, [from, to]);
    running.current = animation;
    // Clipped rather than hidden, which focusing something inside could scroll.
    node.style.overflow = animation ? 'clip' : '';
    const finish = () => {
      running.current = null;
      node.style.overflow = '';
      if (!open) setShown(false);
    };
    // Flushed, so folded content does not reappear for a frame.
    if (animation) animation.onfinish = () => flushSync(finish);
    else finish();
  }, [open]);

  return { ref, shown: shown || open };
}
