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

/**
 * A check's state. It pops or shakes when a running check passes or fails in view, and
 * fades across for any other change.
 */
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
  // Any other change, such as a queued run starting or being skipped, fades across.
  const swapped = useChanged(state, (before, now) => before !== now, 300);
  const Icon = icons[state];
  return (
    <Icon
      size={size}
      className={`${className}${settled ? ` settled-${state}` : swapped ? ' state-swapped' : ''}`}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  );
}
