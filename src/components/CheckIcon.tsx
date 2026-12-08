import { useLayoutEffect, useRef } from 'react';
import { CircleCheck, CircleDashed, CircleMinus, CircleX } from 'lucide-react';
import type { Check } from '../github';
import { useBrief } from '../hooks/useBrief';

const icons = {
  success: CircleCheck,
  failure: CircleX,
  pending: CircleDashed,
  neutral: CircleMinus,
  skipped: CircleMinus,
};

/** A check's state. It pops or shakes when a running check passes or fails in view. */
export function CheckIcon({
  state,
  size,
  className = '',
  label,
}: {
  state: Check['state'];
  size: number;
  className?: string;
  /** Names the state, where no text beside the icon does. */
  label?: string;
}) {
  const before = useRef(state);
  const [settled, setSettled] = useBrief(false, 600);
  useLayoutEffect(() => {
    if (before.current === state) return;
    setSettled(before.current === 'pending' && (state === 'success' || state === 'failure'));
    before.current = state;
  }, [state, setSettled]);
  const Icon = icons[state];
  return (
    <Icon
      size={size}
      className={`${className}${settled ? ` settled-${state}` : ''}`}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  );
}
