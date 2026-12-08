import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { Fold } from './Fold';
import { LabelChips } from './LabelChips';
import { PeopleField } from './PeopleField';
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
  avatars,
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
  /** Pictures by login. They make this a list of people, found by typing a name. */
  avatars?: Record<string, string>;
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
    (name) => !locked.includes(name),
  );
  const matches = all.filter((name) => name.toLowerCase().includes(filter.trim().toLowerCase()));
  const toggle = (name: string) => {
    setBusy(name);
    void onToggle(name, chosen.includes(name)).finally(() => setBusy(''));
  };
  return (
    <div className="toggle-list" role="group" aria-label={title}>
      <div className="toggle-list-heading">
        <span>{title}</span>
        {chosen.length ? (
          <LabelChips
            names={chosen}
            colors={colors}
            avatars={avatars}
            title={`Current ${title.toLowerCase()}`}
          />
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
          {avatars ? (
            <PeopleField
              label={`Find ${title.toLowerCase()}`}
              names={choices && all}
              chosen={chosen}
              avatars={avatars}
              busy={busy}
              disabled={disabled}
              onToggle={toggle}
            />
          ) : (
            <>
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
              ) : !matches.length ? (
                <p className="subtle-empty">Nothing matches.</p>
              ) : (
                <div className="toggle-list-rows">
                  {matches.map((name) => (
                    <label key={name}>
                      {busy === name ? (
                        <Spinner size={13} />
                      ) : (
                        <input
                          type="checkbox"
                          checked={chosen.includes(name)}
                          disabled={disabled || !!busy}
                          onChange={() => toggle(name)}
                        />
                      )}
                      {name}
                    </label>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </Fold>
    </div>
  );
}
