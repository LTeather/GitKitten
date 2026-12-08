import { Pin, PinOff } from 'lucide-react';

/** Pins a row to the top of its list. The menu it is in stays open (useDismissMenus). */
export function PinToggle({
  name,
  pinned,
  onToggle,
}: {
  name: string;
  pinned: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={`pin-toggle${pinned ? ' pinned' : ''}`}
      aria-label={`${pinned ? 'Unpin' : 'Pin'} ${name}`}
      aria-pressed={pinned}
      data-tooltip={pinned ? 'Unpin · drag the row to move it' : 'Pin to the top'}
      onClick={onToggle}
    >
      {pinned ? <PinOff size={13} /> : <Pin size={13} />}
    </button>
  );
}
