import { defaultBranch, defaultFirst } from '../branches';
import { timeAgo } from '../time';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type Ref } from 'react';
import { useMenuActions } from '../appMenu';
import { matchesShortcut, shortcutsBlocked } from '../shortcuts';
import { Check, ChevronDown, GitBranch, GitMerge, Search } from 'lucide-react';
import { shortRef, type Mutation, type Reference, type Snapshot } from '../types';
import { MergeDialog } from './MergeDialog';

interface Props {
  snapshot: Snapshot;
  disabled: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onNewBranch: () => void;
  onRefMenu: (ref: Reference, event: MouseEvent<HTMLElement>) => void;
}

export function BranchPicker({ snapshot, disabled, onMutate, onNewBranch, onRefMenu }: Props) {
  const [query, setQuery] = useState('');
  const [merging, setMerging] = useState(false);
  const picker = useRef<HTMLDetailsElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const show = () => {
    if (picker.current) picker.current.open = true;
    search.current?.focus();
  };
  useMenuActions({
    switch_branch: !disabled && show,
    merge: !disabled && (() => setMerging(true)),
  });
  useEffect(() => {
    const keydown = (event: globalThis.KeyboardEvent) => {
      if (disabled || shortcutsBlocked() || !matchesShortcut(event, 'branch')) return;
      event.preventDefault();
      show();
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [disabled]);

  return (
    <>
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
            <BranchFilter inputRef={search} query={query} onQuery={setQuery} />
            <button className="create-branch" disabled={disabled} onClick={onNewBranch}>
              New branch
            </button>
          </div>
          <BranchList
            snapshot={snapshot}
            query={query}
            label="Branches"
            isSelected={(ref) => ref.current}
            isDisabled={() => disabled}
            // The dropdown stays open underneath the branch's menu.
            onRefMenu={onRefMenu}
            onPick={(ref) =>
              void onMutate({
                action: ref.name.startsWith('refs/remotes/') ? 'checkout_remote' : 'checkout',
                value: ref.name.startsWith('refs/heads/') ? shortRef(ref.name) : ref.name,
              })
            }
          />
          <hr className="menu-divider" />
          <button
            className="branch-merge"
            disabled={disabled}
            onClick={() => {
              picker.current?.removeAttribute('open');
              setMerging(true);
            }}
          >
            <GitMerge size={14} />
            <span>
              Choose a branch to merge into <strong>{snapshot.branch}</strong>
            </span>
          </button>
        </div>
      </details>
      {merging && (
        <MergeDialog
          snapshot={snapshot}
          busy={disabled}
          onMutate={onMutate}
          onClose={() => setMerging(false)}
        />
      )}
    </>
  );
}

export function BranchFilter({
  query,
  onQuery,
  inputRef,
}: {
  query: string;
  onQuery: (query: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <label className="branch-search search-field">
      <Search size={13} />
      <input
        ref={inputRef}
        aria-label="Filter branches"
        placeholder="Filter branches"
        value={query}
        onChange={(event) => onQuery(event.target.value)}
      />
    </label>
  );
}

/** Local and remote-only branches, grouped like GitHub Desktop: the default
 * branch, recently checked-out branches, then everything else (as origin/...). */
export function BranchList({
  snapshot,
  query,
  label,
  isSelected,
  isDisabled,
  onPick,
  onRefMenu,
}: {
  snapshot: Snapshot;
  query: string;
  label: string;
  isSelected: (ref: Reference) => boolean;
  isDisabled: (ref: Reference) => boolean;
  onPick: (ref: Reference) => void;
  onRefMenu?: (ref: Reference, event: MouseEvent<HTMLElement>) => void;
}) {
  const local = snapshot.references.filter((ref) => ref.name.startsWith('refs/heads/'));
  const remotes = snapshot.references.filter((ref) => {
    if (!ref.name.startsWith('refs/remotes/') || ref.name.endsWith('/HEAD')) return false;
    const remote = snapshot.remotes.find((remote) =>
      ref.name.startsWith(`refs/remotes/${remote}/`),
    );
    const name = remote ? ref.name.slice(`refs/remotes/${remote}/`.length) : '';
    return !local.some((branch) => shortRef(branch.name) === name);
  });
  const branches = defaultFirst([...local, ...remotes], snapshot).filter((ref) =>
    shortRef(ref.name).toLowerCase().includes(query.toLowerCase()),
  );
  const defaultName = defaultBranch(snapshot);
  const isDefault = (ref: Reference) =>
    !!defaultName &&
    (ref.name === `refs/heads/${defaultName}` ||
      snapshot.remotes.some((remote) => ref.name === `refs/remotes/${remote}/${defaultName}`));
  const defaults = branches.filter(isDefault);
  const recent = snapshot.recentBranches
    .map((name) => branches.find((ref) => ref.name === `refs/heads/${name}`))
    .filter((ref): ref is Reference => !!ref && !isDefault(ref));
  const others = branches.filter((ref) => !isDefault(ref) && !recent.includes(ref));
  const sections = [
    { title: 'Default branch', refs: defaults },
    { title: 'Recent branches', refs: recent },
    { title: 'Other branches', refs: others },
  ].filter((section) => section.refs.length);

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
    <div role="listbox" aria-label={label} onKeyDown={navigate}>
      {sections.map((section) => (
        <div role="group" aria-label={section.title} key={section.title}>
          <div className="branch-section" aria-hidden="true">
            {section.title}
          </div>
          {section.refs.map((ref) => (
            <button
              type="button"
              role="option"
              aria-selected={isSelected(ref)}
              key={ref.name}
              disabled={isDisabled(ref)}
              onContextMenu={onRefMenu && ((event) => onRefMenu(ref, event))}
              onClick={() => onPick(ref)}
            >
              {isSelected(ref) ? <Check size={13} /> : <GitBranch size={13} />}
              <span>{shortRef(ref.name)}</span>
              {ref.date && (
                <time className="branch-age" dateTime={ref.date} aria-hidden="true">
                  {timeAgo(ref.date)}
                </time>
              )}
            </button>
          ))}
        </div>
      ))}
      {!branches.length && <p className="subtle-empty">No matching branches.</p>}
    </div>
  );
}
