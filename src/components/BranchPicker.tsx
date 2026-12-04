import { useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Check, ChevronDown, GitBranch, Search } from 'lucide-react';
import { shortRef, type Mutation, type Reference, type Snapshot } from '../types';

interface Props {
  snapshot: Snapshot;
  disabled: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onNewBranch: () => void;
  onRefMenu: (ref: Reference, event: MouseEvent<HTMLElement>) => void;
}

export function BranchPicker({ snapshot, disabled, onMutate, onNewBranch, onRefMenu }: Props) {
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLDetailsElement>(null);
  const local = snapshot.references.filter((ref) => ref.name.startsWith('refs/heads/'));
  const remotes = snapshot.references.filter((ref) => {
    if (!ref.name.startsWith('refs/remotes/') || ref.name.endsWith('/HEAD')) return false;
    const remote = snapshot.remotes.find((remote) =>
      ref.name.startsWith(`refs/remotes/${remote}/`),
    );
    const name = remote ? ref.name.slice(`refs/remotes/${remote}/`.length) : '';
    return !local.some((branch) => shortRef(branch.name) === name);
  });
  const branches = [...local, ...remotes].filter((ref) =>
    shortRef(ref.name).toLowerCase().includes(query.toLowerCase()),
  );

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const options = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)'),
    );
    const current = options.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? options.length - 1
          : (current + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length;
    options[next]?.focus();
  }

  return (
    <details
      ref={picker}
      className="branch-picker"
      onToggle={(event) => {
        if (!event.currentTarget.open) setQuery('');
      }}
    >
      <summary
        aria-label="Current branch"
        aria-disabled={disabled}
        onClick={(event) => {
          if (disabled) event.preventDefault();
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !disabled) {
            event.preventDefault();
            event.currentTarget.parentElement?.setAttribute('open', '');
            search.current?.focus();
          }
        }}
      >
        <GitBranch size={17} />
        <div>
          <small>Current branch</small>
          <strong>{snapshot.branch}</strong>
        </div>
        <ChevronDown size={12} />
      </summary>
      <div className="menu-popover branch-menu">
        <div className="branch-search-row">
          <label className="branch-search">
            <Search size={13} />
            <input
              ref={search}
              aria-label="Filter branches"
              placeholder="Filter branches"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <button className="create-branch" disabled={disabled} onClick={onNewBranch}>
            New branch
          </button>
        </div>
        <div role="listbox" aria-label="Branches" onKeyDown={navigate}>
          {branches.map((ref) => (
            <button
              role="option"
              aria-selected={ref.current}
              key={ref.name}
              disabled={disabled}
              onContextMenu={(event) => {
                // Open the branch's actions at the pointer and close the dropdown
                // underneath, so the menu is not stacked on top of it.
                onRefMenu(ref, event);
                picker.current?.removeAttribute('open');
              }}
              onClick={() =>
                void onMutate({
                  action: ref.name.startsWith('refs/remotes/') ? 'checkout_remote' : 'checkout',
                  value: ref.name.startsWith('refs/heads/') ? shortRef(ref.name) : ref.name,
                })
              }
            >
              <GitBranch size={13} />
              <span>{shortRef(ref.name)}</span>
              {ref.current && <Check size={13} />}
            </button>
          ))}
          {!branches.length && <p className="subtle-empty">No matching branches.</p>}
        </div>
      </div>
    </details>
  );
}
