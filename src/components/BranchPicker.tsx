import { defaultBranch, switchableBranches, switchRequest } from '../branches';
import { pinRow } from '../pinRows';
import { moveBranchPin, pinnedFirst, toggleBranchPin, usePins } from '../pins';
import { PinToggle } from './PinToggle';
import { timeAgo } from '../time';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type Ref } from 'react';
import { useSlide } from '../hooks/useSlide';
import { useMenuActions } from '../appMenu';
import { matchesShortcut, shortcutsBlocked } from '../shortcuts';
import { Check, ChevronDown, GitBranch, GitMerge, Search } from 'lucide-react';
import { shortRef, type Mutation, type Reference, type Snapshot } from '../types';
import { MergeDialog } from './MergeDialog';
import type { HistoryView } from '../hooks/useRepository';

interface Props {
  snapshot: Snapshot;
  disabled: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onNewBranch: () => void;
  onRefMenu: (ref: Reference, event: MouseEvent<HTMLElement>) => void;
  /** Change what the history shows: starting a merge shows the branch it goes into. */
  onView: (view: HistoryView) => void;
}

export function BranchPicker({
  snapshot,
  disabled,
  onMutate,
  onNewBranch,
  onRefMenu,
  onView,
}: Props) {
  function closeMerge(merging = false) {
    const current = snapshot.references.find((ref) => ref.current);
    if (merging && current) onView({ reference: current.name, historyFile: '' });
    setMerging(false);
  }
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
            <strong data-tooltip={snapshot.branch} data-tooltip-clipped="">
              {snapshot.branch}
            </strong>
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
            onPick={(ref) => {
              picker.current?.removeAttribute('open');
              picker.current?.querySelector('summary')?.focus();
              void onMutate(switchRequest(ref));
            }}
            pinnable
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
        <MergeDialog snapshot={snapshot} busy={disabled} onMutate={onMutate} onClose={closeMerge} />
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

/** Local and remote-only branches. Pinned ones come first, then groups like GitHub
 * Desktop's: the default branch, recently checked-out branches, then everything
 * else (as origin/...). */
export function BranchList({
  snapshot,
  query,
  label,
  isSelected,
  isDisabled,
  onPick,
  onRefMenu,
  pinnable = false,
  include,
}: {
  snapshot: Snapshot;
  query: string;
  label: string;
  /** Only the branches this accepts; all of them without it. */
  include?: (ref: Reference) => boolean;
  isSelected: (ref: Reference) => boolean;
  isDisabled: (ref: Reference) => boolean;
  onPick: (ref: Reference) => void;
  onRefMenu?: (ref: Reference, event: MouseEvent<HTMLElement>) => void;
  /** Offer a button to pin each branch. */
  pinnable?: boolean;
}) {
  const pins = usePins().branches[snapshot.root] ?? [];
  const list = useSlide<HTMLDivElement>(JSON.stringify(pins), snapshot.root);
  const branches = switchableBranches(snapshot).filter(
    (ref) =>
      (!include || include(ref)) && shortRef(ref.name).toLowerCase().includes(query.toLowerCase()),
  );
  const defaultName = defaultBranch(snapshot);
  const isDefault = (ref: Reference) =>
    !!defaultName &&
    (ref.name === `refs/heads/${defaultName}` ||
      snapshot.remotes.some((remote) => ref.name === `refs/remotes/${remote}/${defaultName}`));
  const movable = pinRow((name, target) => moveBranchPin(snapshot.root, name, target));
  const isPinned = (ref: Reference) => pins.includes(ref.name);
  const pinned = pinnedFirst(branches.filter(isPinned), pins, (ref) => ref.name);
  const defaults = branches.filter((ref) => isDefault(ref) && !isPinned(ref));
  const recent = snapshot.recentBranches
    .map((name) => branches.find((ref) => ref.name === `refs/heads/${name}`))
    .filter((ref): ref is Reference => !!ref && !isDefault(ref) && !isPinned(ref));
  const others = branches.filter(
    (ref) => !isDefault(ref) && !isPinned(ref) && !recent.includes(ref),
  );
  const sections = [
    { title: 'Pinned', refs: pinned },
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
    <div ref={list} role="listbox" aria-label={label} onKeyDown={navigate}>
      {sections.map((section) => (
        <div role="group" aria-label={section.title} key={section.title}>
          <div className="branch-section" aria-hidden="true" data-slide={section.title}>
            {section.title}
          </div>
          {section.refs.map((ref) => (
            <div
              className="branch-option"
              role="presentation"
              key={ref.name}
              data-slide={ref.name}
              {...(pinnable && isPinned(ref) ? movable : undefined)}
            >
              <button
                type="button"
                role="option"
                aria-selected={isSelected(ref)}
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
              {pinnable && (
                <PinToggle
                  name={shortRef(ref.name)}
                  pinned={isPinned(ref)}
                  onToggle={() => toggleBranchPin(snapshot.root, ref.name)}
                />
              )}
            </div>
          ))}
        </div>
      ))}
      {!branches.length && <p className="subtle-empty">No matching branches.</p>}
    </div>
  );
}
