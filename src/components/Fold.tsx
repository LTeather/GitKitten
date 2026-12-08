import { useRef, type ReactNode } from 'react';
import { FoldContext, useFold } from '../hooks/useFold';

/** Content that unfolds when opened. It is removed once it has folded away. */
export function Fold({ id, open, children }: { id?: string; open: boolean; children: ReactNode }) {
  const { ref, shown, growing } = useFold<HTMLDivElement>(open);
  // The parent may stop passing the content as it closes.
  const last = useRef(children);
  if (open) last.current = children;
  return (
    <div ref={ref} id={id} className="fold" hidden={!shown} inert={!open}>
      <FoldContext.Provider value={growing}>{shown && last.current}</FoldContext.Provider>
    </div>
  );
}
