import type { ReactNode } from 'react';
import { Spinner } from './Spinner';

/** Covers what is on show while another repository is read, so it never looks stuck. */
export function OpeningFrame({ name, children }: { name: string | null; children: ReactNode }) {
  return (
    <div className="opening-frame" aria-busy={!!name}>
      {/* What is underneath still belongs to the previous repository. */}
      <div className="opening-content" inert={!!name}>
        {children}
      </div>
      {name && (
        <div className="opening-cover loading-message" role="status">
          <Spinner size={22} />
          <span>
            Opening <strong>{name}</strong>…
          </span>
        </div>
      )}
    </div>
  );
}
