import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MOTION_FAST, play } from '../motion';
import { FolderOpen, GitBranch, Search, Zap } from 'lucide-react';
import { searchPalette, type PaletteItem } from '../palette';
import { shortcutKeys } from '../shortcuts';
import { Modal } from './Modal';

const icons = { action: Zap, branch: GitBranch, repository: FolderOpen };
const kinds = { action: '', branch: 'Switch branch', repository: 'Open repository' };

/** One searchable list of actions, branches and repositories. */
export function CommandPalette({ items, onClose }: { items: PaletteItem[]; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const found = searchPalette(items, query);
  const position = Math.min(active, found.length - 1);
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [position, query]);
  // The highlight glides from one result to the next, and jumps when the results change.
  const highlight = useRef<HTMLSpanElement>(null);
  const placedFor = useRef<string | null>(null);
  /** Put the highlight on the chosen result, gliding there or not. */
  const place = (gliding: boolean) => {
    const glow = highlight.current;
    const item = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!glow) return;
    glow.hidden = !item?.offsetHeight;
    if (!item) return;
    glow.style.transition = gliding ? '' : 'none';
    glow.style.transform = `translateY(${item.offsetTop}px)`;
    glow.style.height = `${item.offsetHeight}px`;
  };
  useLayoutEffect(() => {
    place(placedFor.current === query);
    placedFor.current = query;
  });
  // The dialog lays the list out after it opens, and results change its size.
  useEffect(() => {
    const node = list.current;
    if (!node) return;
    const observer = new ResizeObserver(() => place(false));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  // New results fade up as the search changes.
  const searched = useRef(query);
  useLayoutEffect(() => {
    if (searched.current === query || !list.current) return;
    searched.current = query;
    play(list.current, [{ opacity: 0.35 }, { opacity: 1 }], MOTION_FAST);
  }, [query]);
  function choose(item: PaletteItem | undefined) {
    if (!item) return;
    onClose();
    // Once the palette has gone, so that the action can move the focus.
    setTimeout(() => void item.run());
  }
  return (
    <Modal
      title="Command palette"
      className="command-palette"
      initialFocus=".palette-search input"
      onClose={onClose}
    >
      <label className="palette-search">
        <Search size={16} aria-hidden="true" />
        <input
          role="combobox"
          aria-label="Search actions, branches and repositories"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={found[position] && `palette-${position}`}
          placeholder="Search actions, branches and repositories"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              choose(found[position]);
            } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && found.length) {
              event.preventDefault();
              const by = event.key === 'ArrowDown' ? 1 : -1;
              setActive((position + by + found.length) % found.length);
            }
          }}
        />
      </label>
      <div
        className="palette-list"
        id="palette-list"
        role="listbox"
        aria-label="Results"
        ref={list}
      >
        <span className="palette-highlight" ref={highlight} aria-hidden="true" hidden />
        {found.map((item, index) => {
          const Icon = icons[item.kind];
          return (
            <div
              key={item.id}
              id={`palette-${index}`}
              className="palette-item"
              role="option"
              aria-selected={index === position}
              // Not mouseenter, which scrolling by keyboard also causes.
              onMouseMove={() => index !== position && setActive(index)}
              onClick={() => choose(item)}
            >
              <Icon size={14} aria-hidden="true" />
              <span className="palette-label">{item.label}</span>
              <span className="palette-detail">{item.detail ?? kinds[item.kind]}</span>
              {item.shortcut && (
                <span className="palette-keys">
                  {shortcutKeys(item.shortcut).map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {!found.length && <p className="subtle-empty">Nothing matches “{query}”.</p>}
    </Modal>
  );
}
