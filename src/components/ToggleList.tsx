import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { Fold } from './Fold';
import { LabelChips } from './LabelChips';
import { Spinner } from './Spinner';

/**
 * Names shown as chips, such as labels or reviewers, with a list to change them.
 * Every tick is sent straight away, one at a time, so changes made by someone
 * else in the meantime are kept.
 */
export function ToggleList({
  title,
  empty,
  chosen,
  colors,
  locked = [],
  choices,
  disabled,
  onOpen,
  onToggle,
}: {
  title: string;
  /** Shown when nothing is chosen. */
  empty: string;
  chosen: string[];
  /** Colours of chosen labels. */
  colors?: Record<string, string>;
  /** Chosen on GitHub, and only changed there. */
  locked?: string[];
  /** Everything that can be chosen; null while loading. */
  choices: string[] | null;
  disabled?: boolean;
  /** The list was opened, so its choices are needed. */
  onOpen: () => void;
  onToggle: (name: string, remove: boolean) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState('');
  // Keep what is chosen visible even if it can no longer be picked.
  const all = [...new Set([...(choices ?? []), ...chosen])].filter(
    (name) => !locked.includes(name) && name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  return (
    <div className="toggle-list" role="group" aria-label={title}>
      <div className="toggle-list-heading">
        <span>{title}</span>
        {chosen.length ? (
          <LabelChips names={chosen} colors={colors} title={`Current ${title.toLowerCase()}`} />
        ) : (
          <small>{empty}</small>
        )}
        <button
          aria-label={`Edit ${title.toLowerCase()}`}
          aria-expanded={open}
          data-tooltip={`Edit ${title.toLowerCase()}`}
          disabled={disabled}
          onClick={() => {
            if (!open) onOpen();
            setFilter('');
            setOpen(!open);
          }}
        >
          <Pencil size={12} />
        </button>
      </div>
      <Fold open={open}>
        <div
          className="toggle-list-choices"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }}
        >
          <input
            type="search"
            autoFocus
            aria-label={`Find ${title.toLowerCase()}`}
            placeholder="Filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {!choices ? (
            <p className="subtle-empty loading-message">Loading…</p>
          ) : !all.length ? (
            <p className="subtle-empty">Nothing matches.</p>
          ) : (
            <div className="toggle-list-rows">
              {all.map((name) => (
                <label key={name}>
                  {busy === name ? (
                    <Spinner size={13} />
                  ) : (
                    <input
                      type="checkbox"
                      checked={chosen.includes(name)}
                      disabled={disabled || !!busy}
                      onChange={() => {
                        setBusy(name);
                        void onToggle(name, chosen.includes(name)).finally(() => setBusy(''));
                      }}
                    />
                  )}
                  {name}
                </label>
              ))}
            </div>
          )}
        </div>
      </Fold>
    </div>
  );
}
