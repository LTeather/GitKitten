import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { MOTION_BASE, MOTION_SLOW, play } from '../motion';

interface Growing {
  height: () => number;
  /** Continue from a height to that of the content it has now. */
  growFrom: (height: number) => void;
}
/** The fold around some content, for `useGrowth`. */
export const FoldContext = createContext<Growing | null>(null);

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

  const { start, growing } = useMemo(() => {
    /** Animate to the content's height, or to nothing. */
    function start(opening: boolean, from: Keyframe, duration: number) {
      const node = ref.current!;
      running.current?.cancel();
      const to = opening
        ? { height: `${node.offsetHeight}px`, opacity: '1' }
        : { height: '0px', opacity: '0' };
      const animation = play(node, [from, to], duration);
      running.current = animation;
      // Clipped rather than hidden, which focusing something inside could scroll.
      node.style.overflow = animation ? 'clip' : '';
      const finish = () => {
        running.current = null;
        node.style.overflow = '';
        if (!opening) setShown(false);
      };
      // Flushed, so folded content does not reappear for a frame.
      if (animation) animation.onfinish = () => flushSync(finish);
      else finish();
    }
    const growing: Growing = {
      height: () => ref.current?.offsetHeight ?? 0,
      growFrom(height) {
        const node = ref.current;
        if (!node || !previous.current) return;
        const { opacity } = getComputedStyle(node);
        start(true, { height: `${height}px`, opacity }, MOTION_SLOW);
      },
    };
    return { start, growing };
  }, []);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || previous.current === open) return;
    previous.current = open;
    // Reversing part-way continues from where it is.
    const from =
      running.current || !open
        ? { height: `${node.offsetHeight}px`, opacity: getComputedStyle(node).opacity }
        : { height: '0px', opacity: '0' };
    start(open, from, MOTION_BASE);
  }, [open, start]);

  return { ref, shown: shown || open, growing };
}

/**
 * Lets the `Fold` around a component grow smoothly when something has loaded, which
 * `stage` tells by changing. Other changes of size stay instant.
 */
export function useGrowth(stage: string) {
  const fold = useContext(FoldContext);
  const shown = useRef(stage);
  const height = useRef(0);
  // While the new stage renders, the page still has the old one.
  if (shown.current !== stage && fold) height.current = fold.height();
  useLayoutEffect(() => {
    if (shown.current === stage) return;
    shown.current = stage;
    fold?.growFrom(height.current);
  }, [stage, fold]);
}

/**
 * Unfolds the element with the returned ref once, as it first appears, when `arriving`:
 * for something new in a list already on show, such as a comment just posted.
 */
export function useUnfold<T extends HTMLElement>(arriving: boolean | undefined) {
  const ref = useRef<T>(null);
  const first = useRef(arriving);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !first.current) return;
    const height = node.offsetHeight;
    const animation = play(
      node,
      [
        { height: '0px', opacity: 0 },
        { height: `${height}px`, opacity: 1 },
      ],
      MOTION_SLOW,
    );
    if (!animation) return;
    node.style.overflow = 'clip';
    animation.onfinish = animation.oncancel = () => (node.style.overflow = '');
    return () => animation.cancel();
  }, []);
  return ref;
}
