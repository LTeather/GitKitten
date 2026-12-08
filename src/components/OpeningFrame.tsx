import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { MOTION_SLOW, play } from '../motion';
import { Spinner } from './Spinner';

/** Covers what is on show while another repository or branch is read, so it never looks stuck. */
export function OpeningFrame({
  action = 'Opening',
  name,
  children,
}: {
  action?: string;
  name: string | null;
  children: ReactNode;
}) {
  // The cover outlasts `name` while it fades to show the result.
  const [shown, setShown] = useState(name);
  if (name && name !== shown) setShown(name);
  const cover = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (name || !cover.current) return;
    // Quick loads never showed it, or only faintly.
    const { opacity } = getComputedStyle(cover.current);
    const fade =
      Number(opacity) > 0 && play(cover.current, [{ opacity }, { opacity: 0 }], MOTION_SLOW);
    if (!fade) return setShown(null);
    fade.onfinish = () => flushSync(() => setShown(null));
    return () => fade.cancel();
  }, [name]);
  return (
    <div className="opening-frame" aria-busy={!!name}>
      {/* What is underneath still belongs to the previous repository or branch. */}
      <div className="opening-content" inert={!!name}>
        {children}
      </div>
      {shown && (
        <div
          ref={cover}
          className={`opening-cover loading-message${name ? '' : ' leaving'}`}
          role={name ? 'status' : undefined}
          aria-hidden={!name || undefined}
        >
          <Spinner size={22} />
          <span>
            {action} <strong>{shown}</strong>…
          </span>
        </div>
      )}
    </div>
  );
}
