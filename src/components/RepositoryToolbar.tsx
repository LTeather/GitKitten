import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { ArrowDown, ArrowUp, ChevronDown, FolderOpen, RefreshCw, Upload } from 'lucide-react';
import type { Mutation, Reference, RemoteStatus, Snapshot } from '../types';
import { BranchPicker } from './BranchPicker';
import { repositoryName } from '../paths';
import { lastFetched, recordFetch, syncAction } from '../sync';
import { SyncCounts } from './SyncCounts';
import { matchesShortcut, shortcutsBlocked } from '../shortcuts';

interface Props {
  snapshot: Snapshot;
  /** Tags made in the app that go out with the next push. */
  tagsToPush?: number;
  recentRepositories: string[];
  /** Background-fetched counts for the other recent projects, by path. */
  remoteStatus?: Record<string, RemoteStatus>;
  busy: boolean;
  fetching: boolean;
  onOpen: () => Promise<void>;
  onClone: () => void;
  onRecent: (path: string) => Promise<void>;
  onMutate: (request: Mutation) => Promise<boolean>;
  onInput: (action: string, title: string, placeholder: string) => void;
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
  tagsToPush = 0,
  recentRepositories,
  remoteStatus = {},
  busy,
  fetching,
  onOpen,
  onClone,
  onRecent,
  onMutate,
  onInput,
  onRefMenu,
  brand,
  actions,
  onRemotes,
}: Props) {
  const [preferredRemote, setPreferredRemote] = useState('');
  const [lastFetch, setLastFetch] = useState(() => lastFetched(snapshot.root));
  // Background fetches record their time too; pick it up when the snapshot reloads.
  useEffect(() => setLastFetch(lastFetched(snapshot.root)), [snapshot]);
  const state = syncAction(snapshot, preferredRemote, tagsToPush);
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
      if (['fetch', 'pull', 'pull_ff_only'].includes(request.action)) {
        setLastFetch(recordFetch(snapshot.root));
      }
    }
  }

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (blocked || shortcutsBlocked()) return;
      if (matchesShortcut(event, 'newBranch')) {
        event.preventDefault();
        onInput('branch_create', 'Create branch', 'feature/my-branch');
      }
      if (matchesShortcut(event, 'push') && state.action !== 'none') {
        event.preventDefault();
        void run({ action: 'push', value: state.remote });
      }
      if (matchesShortcut(event, 'pull') && snapshot.upstream) {
        event.preventDefault();
        void run({ action: 'pull' });
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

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
            <button
              key={path}
              className="recent-menu-item"
              data-tooltip={path}
              onClick={() => void onRecent(path)}
            >
              <span>{repositoryName(path)}</span>
              {path === snapshot.root ? (
                <SyncCounts ahead={snapshot.ahead} behind={snapshot.behind} />
              ) : (
                remoteStatus[path] && (
                  <SyncCounts ahead={remoteStatus[path].ahead} behind={remoteStatus[path].behind} />
                )
              )}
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
          {!fetching && state.action !== 'none' && (
            <SyncCounts ahead={snapshot.ahead} behind={snapshot.behind} />
          )}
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
              data-tooltip="Merges when your branch has diverged, or rebases if Git's pull.rebase is set"
              onClick={() => void run({ action: 'pull' })}
            >
              Pull
            </button>
            <button
              disabled={blocked || !snapshot.upstream}
              onClick={() => void run({ action: 'pull_ff_only' })}
            >
              Pull (fast-forward only)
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
