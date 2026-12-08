import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Fold } from './Fold';

/** A pull request, issue or workflow run in a list, which opens in place. */
export function ItemCard({
  icon,
  title,
  meta,
  aside,
  labels,
  open,
  onToggle,
  children,
}: {
  /** Coloured by the item's state. */
  icon: ReactNode;
  title: string;
  meta: ReactNode;
  /** A short status at the end of the line below the title. */
  aside?: ReactNode;
  labels?: ReactNode;
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  return (
    <article className={`github-card item-card${open ? ' expanded' : ''}`}>
      {/* The whole header is clickable; the button inside it is for the keyboard. */}
      <div className="item-header" onClick={onToggle}>
        <span className="item-icon">{icon}</span>
        <button className="pr-title" aria-expanded={open}>
          <strong>{title}</strong>
        </button>
        <ChevronRight className="item-chevron" size={14} aria-hidden="true" />
        <p className="item-meta">
          <span>{meta}</span>
          {aside}
        </p>
        {labels}
      </div>
      <Fold open={open}>{children}</Fold>
    </article>
  );
}
