import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, FolderOpen, RefreshCw, Upload } from 'lucide-react';
import type { Mutation, Reference, Snapshot } from '../types';
import { BranchPicker } from './BranchPicker';
import { repositoryName } from '../paths';
import { syncAction } from '../sync';

interface Props {
  snapshot: Snapshot;
  recentRepositories: string[];
  busy: boolean;
  fetching: boolean;
  onOpen: () => Promise<void>;
  onClone: () => void;
  onRecent: (path: string) => Promise<void>;
  onMutate: (request: Mutation) => Promise<boolean>;
  onInput: (action: string, title: string, placeholder: string) => void;
  onConfirm: (title: string, message: string, request: Mutation) => void;
  onRefMenu: (ref: Reference, event: MouseEvent<HTMLElement>) => void;
  /** The app's logo, shown after the sync control now that there is no header. */
  brand?: ReactNode;
  /** Sandbox badge and account menu, at the far end. */
  actions?: ReactNode;
  onRemotes?: () => void;
}

/** Space the brand needs with its name, and as the cat alone (padding included). */
const BRAND_FULL = 190;
const BRAND_ICON = 80;

export function RepositoryToolbar({
  snapshot,
  recentRepositories,
  busy,
  fetching,
  onOpen,
  onClone,
  onRecent,
  onMutate,
  onInput,
  onConfirm,
  onRefMenu,
  brand,
  actions,
  onRemotes,
}: Props) {
  const [preferredRemote, setPreferredRemote] = useState('');
  const [lastFetch, setLastFetch] = useState(
    () => localStorage.getItem(`gitkitten.fetch.${snapshot.root}`) || '',
  );
  const state = syncAction(snapshot, preferredRemote);
  const blocked = busy || !!snapshot.operation;
  const SyncIcon =
    state.action === 'push'
      ? ArrowUp
      : state.action === 'pull'
        ? ArrowDown
        : state.action === 'publish'
          ? Upload
          : RefreshCw;
  const detail =
    state.action === 'fetch' && lastFetch
      ? `Last fetched ${new Date(lastFetch).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
      : state.detail;

  async function run(request: Mutation) {
    if (await onMutate(request)) {
      if (['fetch', 'pull', 'pull_merge'].includes(request.action)) {
        const timestamp = new Date().toISOString();
        setLastFetch(timestamp);
        localStorage.setItem(`gitkitten.fetch.${snapshot.root}`, timestamp);
      }
    }
  }

  // Show the brand with its name when it fits, then just the cat, then nothing,
  // measuring the space the other toolbar items leave.
  const toolbar = useRef<HTMLDivElement>(null);
  const hasBrand = !!brand;
  const hasActions = !!actions;
  const [brandFit, setBrandFit] = useState<'full' | 'icon' | 'none'>('full');
  useLayoutEffect(() => {
    const element = toolbar.current;
    if (!element || !hasBrand) return;
    const measure = () => {
      const used = Array.from(element.children)
        .filter((child) => !child.matches('.toolbar-brand, .toolbar-spacer'))
        .reduce((sum, child) => sum + child.getBoundingClientRect().width, 0);
      const free = element.clientWidth - used;
      setBrandFit(free >= BRAND_FULL ? 'full' : free >= BRAND_ICON ? 'icon' : 'none');
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    Array.from(element.children).forEach((child) => observer.observe(child));
    return () => observer.disconnect();
    // Whether they exist, not their identity: App re-creates them each render.
  }, [hasBrand, hasActions]);

  return (
    <div className="workspace-toolbar desktop-toolbar" ref={toolbar}>
      <details className="repo-picker">
        <summary>
          <FolderOpen size={18} />
          <div>
            <small>Current repository</small>
            <strong>{repositoryName(snapshot.root)}</strong>
          </div>
          <ChevronDown size={12} />
        </summary>
        <div className="menu-popover">
          <button onClick={() => void onOpen()}>Open repository…</button>
          <button onClick={onClone}>Clone repository…</button>
          {!!recentRepositories.length && <hr className="menu-divider" />}
          {recentRepositories.map((path) => (
            <button key={path} data-tooltip={path} onClick={() => void onRecent(path)}>
              {repositoryName(path)}
            </button>
          ))}
        </div>
      </details>
      <BranchPicker
        snapshot={snapshot}
        disabled={blocked}
        onMutate={onMutate}
        onNewBranch={() => onInput('branch_create', 'Create branch', 'feature/my-branch')}
        onRefMenu={onRefMenu}
      />
      <div className="sync-control">
        <button
          className="sync-primary"
          disabled={blocked || state.action === 'none'}
          onClick={() =>
            void run({
              action: state.action === 'publish' ? 'push' : state.action,
              value: state.remote,
            })
          }
        >
          <SyncIcon size={18} className={fetching ? 'spinning' : undefined} />
          <div>
            <strong>{fetching ? 'Fetching…' : state.title}</strong>
            <small>{fetching ? 'Checking for remote changes' : detail}</small>
          </div>
        </button>
        <details className="sync-menu">
          <summary aria-label="Sync options">
            <ChevronDown size={13} />
          </summary>
          <div className="menu-popover">
            {!snapshot.upstream && snapshot.remotes.length > 1 && (
              <label className="sync-remote-label">
                Remote
                <select
                  aria-label="Publish remote"
                  value={state.remote}
                  onChange={(event) => setPreferredRemote(event.target.value)}
                >
                  {snapshot.remotes.map((remote) => (
                    <option key={remote}>{remote}</option>
                  ))}
                </select>
              </label>
            )}
            <button
              disabled={blocked || !state.remote}
              onClick={() => void run({ action: 'fetch', value: state.remote })}
            >
              Fetch {state.remote || 'remote'}
            </button>
            {snapshot.remotes.length > 1 && (
              <button disabled={blocked} onClick={() => void run({ action: 'fetch' })}>
                Fetch all remotes
              </button>
            )}
            <button
              disabled={blocked || !snapshot.upstream}
              onClick={() => void run({ action: 'pull' })}
            >
              Pull (fast-forward only)
            </button>
            <button
              disabled={blocked || !snapshot.upstream}
              onClick={() =>
                onConfirm(
                  'Pull with merge?',
                  'Fetch and merge upstream changes into your current branch?',
                  { action: 'pull_merge' },
                )
              }
            >
              Pull with merge…
            </button>
            <button
              disabled={blocked || state.action === 'none'}
              onClick={() => void run({ action: 'push', value: state.remote })}
            >
              {snapshot.upstream ? 'Push' : 'Publish branch'}
            </button>
            <button
              disabled={blocked}
              onClick={() => onInput('stash_save', 'Stash changes', 'A note for later')}
            >
              Stash changes…
            </button>
            {onRemotes && <button onClick={onRemotes}>Manage remotes…</button>}
          </div>
        </details>
      </div>
      {brand && brandFit !== 'none' && (
        <div className={`toolbar-brand ${brandFit === 'icon' ? 'icon-only' : ''}`}>{brand}</div>
      )}
      <div className="toolbar-spacer" />
      {actions && <div className="toolbar-actions">{actions}</div>}
    </div>
  );
}
