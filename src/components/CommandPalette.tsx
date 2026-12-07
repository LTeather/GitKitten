import { useEffect, useRef, useState } from 'react';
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
