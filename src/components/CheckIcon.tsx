import { CircleCheck, CircleDashed, CircleMinus, CircleX } from 'lucide-react';
import type { Check } from '../github';
import { useChanged } from '../hooks/useChanged';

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
  const settled = useChanged(
    state,
    (before, now) => before === 'pending' && (now === 'success' || now === 'failure'),
    600,
  );
  const Icon = icons[state];
  return (
    <Icon
      size={size}
      className={`${className}${settled ? ` settled-${state}` : ''}`}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  );
}
