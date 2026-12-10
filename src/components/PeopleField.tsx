import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { matchingNames } from '../suggest';
import { Spinner } from './Spinner';
import { besideField } from './SuggestField';
import { UserAvatar } from './UserAvatar';

interface Props {
  label: string;
  /** Everyone who can be chosen or already is; null while loading. */
  names: string[] | null;
  chosen: string[];
  avatars: Record<string, string>;
  /** Who is being added or removed. */
  busy: string;
  disabled?: boolean;
  onToggle: (name: string) => void;
}

/** Finds people by name in a list that stays open while choosing, so several can be chosen. */
export function PeopleField({ label, names, chosen, avatars, busy, disabled, onToggle }: Props) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [filter, setFilter] = useState('');
  // Opens once the field is clicked or typed in, not by itself.
  const [listing, setListing] = useState(false);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const shown = matchingNames(names ?? [], filter);
  const current = Math.min(active, shown.length - 1);
  const open = listing && shown.length > 0;

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => field.current && setPosition(besideField(field.current));
    const scroll = (event: Event) => event.target !== list.current && place();
    place();
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(`${id}-${current}`)?.scrollIntoView({ block: 'nearest' });
  }, [id, open, current]);

  function toggle(name: string) {
    if (disabled || busy) return;
    setFilter('');
    setActive(Math.max(0, names?.indexOf(name) ?? 0));
    onToggle(name);
  }
  return (
    <>
      <input
        ref={field}
        role="combobox"
        autoFocus
        autoComplete="off"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${current}` : undefined}
        placeholder="Type a name"
        value={filter}
        onChange={(event) => {
          setFilter(event.target.value);
          setActive(0);
          setListing(true);
        }}
        onClick={() => setListing(true)}
        onBlur={() => setListing(false)}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing)
            return;
          const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
          if (step && !open) setListing(true);
          else if (step) setActive((current + step + shown.length) % shown.length);
          else if (event.key === 'Enter' && open) toggle(shown[current]);
          else return;
          event.preventDefault();
        }}
      />
      {!names ? (
        <p className="subtle-empty loading-message">Loading…</p>
      ) : (
        !shown.length && <p className="subtle-empty">Nobody matches.</p>
      )}
      {open &&
        createPortal(
          <ul
            ref={list}
            id={id}
            className="suggestions people choice-menu"
            role="listbox"
            aria-multiselectable="true"
            aria-label={label}
            aria-busy={!!busy}
            style={position ?? { visibility: 'hidden' }}
            // Keeps the field focused, also when the scrollbar is used.
            onMouseDown={(event) => event.preventDefault()}
          >
            {shown.map((name, index) => (
              <li
                key={name}
                id={`${id}-${index}`}
                className={index === current ? 'active' : undefined}
                role="option"
                aria-label={name}
                aria-selected={chosen.includes(name)}
                aria-disabled={disabled || !!busy}
                onMouseMove={() => setActive(index)}
                onClick={() => toggle(name)}
              >
                <UserAvatar login={name} url={avatars[name]} />
                <strong>{name}</strong>
                {busy === name ? (
                  <Spinner size={13} />
                ) : (
                  chosen.includes(name) && <Check size={13} aria-hidden="true" />
                )}
              </li>
            ))}
          </ul>,
          // Inside a modal dialog, so the list shows above it rather than behind.
          field.current?.closest('dialog') ?? document.body,
        )}
    </>
  );
}
