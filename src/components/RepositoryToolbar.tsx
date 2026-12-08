import { ChoicePicker } from './ChoicePicker';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { ArrowDown, ArrowUp, ChevronDown, FolderOpen, RefreshCw, Upload, X } from 'lucide-react';
import type { Mutation, Reference, RemoteStatus, Snapshot } from '../types';
import { BranchPicker } from './BranchPicker';
import { PullRequestBadge } from './PullRequestBadge';
import { useChanged } from '../hooks/useChanged';
import { useSlide } from '../hooks/useSlide';
import { useBranchPull } from '../hooks/useBranchPull';
import type { HistoryView } from '../hooks/useRepository';
import { displayPath, repositoryName } from '../paths';
import { lastFetched, recordFetch, syncAction } from '../sync';
import { ChangesDot, SyncCounts } from './SyncCounts';
import { useMenuActions } from '../appMenu';
import { matchesShortcut, shortcutsBlocked } from '../shortcuts';
import { pinRow } from '../pinRows';
import { moveRepositoryPin, toggleRepositoryPin, usePins } from '../pins';
import { PinToggle } from './PinToggle';
import { readDrag, type DragPayload } from '../dragging';
import { Spinner } from './Spinner';
import { TransferBar, transferText } from './TransferBar';
import { useTransfer } from '../hooks/useTransfer';
import { api } from '../api';

interface Props {
  snapshot: Snapshot;
  /** Tags made in the app that go out with the next push. */
  tagsToPush?: number;
  recentRepositories: string[];
  /** Background-fetched counts for the other recent projects, by path. */
  remoteStatus?: Record<string, RemoteStatus>;
  busy: boolean;
  /** Another repository that is being opened. */
  openingPath?: string | null;
  /** The folder the repository was opened by, which its transfers are known by. */
  path: string;
  /** The repository's running action (for example "push"), shown on the sync button. */
  syncing: string;
  /** Changes when a fetch, pull or push succeeds. */
  synced?: number;
  onOpen: () => Promise<void>;
  onClone: () => void;
  onNew: () => void;
  /** Open the dialog that groups repositories into workspaces. */
  onWorkspaces?: () => void;
  /** Named groups of repositories, listed as sections of the repository menu. */
  workspaces?: { name: string; paths: string[] }[];
  onRecent: (path: string) => Promise<void>;
  onRepositoryMenu?: (path: string, event: MouseEvent<HTMLElement>) => void;
  onMutate: (request: Mutation) => Promise<boolean>;
  onInput: (action: string, title: string, placeholder: string) => void;
  onRefMenu: (ref: Reference, event: MouseEvent<HTMLElement>) => void;
  /** The app's logo, shown after the sync control now that there is no header. */
  brand?: ReactNode;
  /** Account menu, at the far end. */
  actions?: ReactNode;
  onRemotes?: () => void;
  /** Create a GitHub repository for a repository with no remote, and push. */
  onPublishRepository?: () => void;
  /** Open the new pull request form for the current branch. */
  onCreatePullRequest?: () => void;
  /** Confirm replacing the diverged upstream branch with this one. */
  onForcePush?: () => void;
  /** Change what the history shows, when a merge starts. */
  onView: (view: HistoryView) => void;
  /** Show a pull request in the GitHub panel. */
  onPullRequest: (number: number) => void;
  /** Changes when a pull request may have been opened, merged or closed here. */
  pullsVersion: number;
  onError: (message: string) => void;
  /** A commit or branch dragged onto the current branch. */
  onDropOnBranch?: (drop: DragPayload) => void;
}

/** Space the brand needs with its name, and as the cat alone (padding included). */
const BRAND_FULL = 190;
const BRAND_ICON = 76;

/** How many repositories are listed as recent; more would empty the owners' groups. */
const RECENT = 3;

export function RepositoryToolbar({
  snapshot,
  tagsToPush = 0,
  recentRepositories,
  remoteStatus = {},
  busy,
  openingPath = null,
  syncing,
  synced,
  path,
  onOpen,
  onClone,
  onNew,
  onWorkspaces,
  workspaces = [],
  onRecent,
  onRepositoryMenu,
  onMutate,
  onInput,
  onRefMenu,
  brand,
  actions,
  onRemotes,
  onPublishRepository,
  onCreatePullRequest,
  onForcePush,
  onView,
  onPullRequest,
  pullsVersion,
  onError,
  onDropOnBranch,
}: Props) {
  const branchPull = useBranchPull(snapshot, pullsVersion);
  const [preferredRemote, setPreferredRemote] = useState('');
  const [dropping, setDropping] = useState(false);
  const [lastFetch, setLastFetch] = useState(() => lastFetched(snapshot.root));
  // Background fetches record their time too; pick it up when the snapshot reloads.
  useEffect(() => setLastFetch(lastFetched(snapshot.root)), [snapshot]);
  const state = syncAction(snapshot, preferredRemote, tagsToPush);
  // Like the commit counts, tags are only counted once the branch is published.
  const countedTags = snapshot.upstream ? tagsToPush : 0;
  const blocked = busy || !!openingPath || !!snapshot.operation;
  const SyncIcon =
    state.action === 'push'
      ? ArrowUp
      : state.action === 'pull'
        ? ArrowDown
        : state.action === 'publish' || state.action === 'publish_repo'
          ? Upload
          : RefreshCw;
  // A fetch, pull or push in progress replaces the button's text and spins.
  const remote = state.remote || 'the remote';
  const progress: [string, string] | null =
    syncing === 'fetch'
      ? ['Fetching…', 'Checking for remote changes']
      : syncing === 'pull' || syncing === 'pull ff only'
        ? ['Pulling…', `Bringing in commits from ${remote}`]
        : syncing === 'push'
          ? state.action === 'publish'
            ? ['Publishing…', `Creating the branch on ${remote}`]
            : ['Pushing…', `Sending commits to ${remote}`]
          : syncing === 'push force lease'
            ? ['Force pushing…', `Replacing the branch on ${remote}`]
            : null;
  const transfer = useTransfer(path, !!progress);
  // The bar fills up from where it was, then fades.
  const reached = useRef(0);
  if (progress) reached.current = transfer.progress?.percent ?? 0;
  const finishing = useChanged(synced, () => true, 750);
  const progressDetail = transfer.cancelling
    ? 'Cancelling…'
    : transfer.progress
      ? transferText(transfer.progress)
      : progress?.[1];
  const detail =
    state.action === 'fetch' && lastFetch
      ? `Last fetched ${new Date(lastFetch).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
      : state.detail;

  // Diverged from its upstream, as after rewriting pushed commits.
  const diverged = !!snapshot.upstream && snapshot.ahead > 0 && snapshot.behind > 0;
  const onDefault = snapshot.branch === (snapshot.defaultBranch ?? 'main');
  function primary() {
    if (state.action === 'publish_repo') onPublishRepository?.();
    else
      void run({
        action: state.action === 'publish' ? 'push' : state.action,
        value: state.remote,
      });
  }

  async function run(request: Mutation) {
    if (await onMutate(request)) {
      if (['fetch', 'pull', 'pull_ff_only'].includes(request.action)) {
        setLastFetch(recordFetch(snapshot.root));
      }
    }
  }

  const newBranch = () => onInput('branch_create', 'Create branch', 'feature/my-branch');
  const stash = () => onInput('stash_save', 'Stash changes', 'A note for later');
  const pull = () => void run({ action: 'pull' });
  const fetch = () => void run({ action: 'fetch', value: state.remote });
  function push() {
    if (state.action === 'publish_repo') onPublishRepository?.();
    else void run({ action: 'push', value: state.remote });
  }
  useMenuActions({
    new_branch: !blocked && newBranch,
    push: !blocked && state.action !== 'none' && push,
    pull: !blocked && !!snapshot.upstream && pull,
    fetch: !blocked && !!state.remote && fetch,
    force_push: !blocked && diverged && onForcePush,
    create_pull: !!snapshot.upstream && !onDefault && onCreatePullRequest,
    stash: !blocked && !!snapshot.files.length && stash,
    remotes: onRemotes,
  });

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (blocked || shortcutsBlocked()) return;
      if (matchesShortcut(event, 'newBranch')) {
        event.preventDefault();
        newBranch();
      }
      if (matchesShortcut(event, 'push') && state.action !== 'none') {
        event.preventDefault();
        push();
      }
      if (matchesShortcut(event, 'pull') && snapshot.upstream) {
        event.preventDefault();
        pull();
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

  // Like GitHub Desktop's grouped list: pinned repositories, the active one's
  // workspaces, recently opened ones, then the remaining repositories grouped by their remote owner.
  const pinned = usePins().repositories;
  const list = useSlide<HTMLDivElement>(JSON.stringify(pinned));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [owners, setOwners] = useState<Record<string, string>>({});
  const repositoryPaths = JSON.stringify([
    ...new Set([...recentRepositories, ...pinned, ...workspaces.flatMap((item) => item.paths)]),
  ]);
  // Resolve local remotes only while the menu is open. No GitHub API permission
  // is needed, and one read at a time keeps a long recent list inexpensive.
  useEffect(() => {
    if (!pickerOpen) return;
    let stopped = false;
    void (async () => {
      for (const path of JSON.parse(repositoryPaths) as string[]) {
        const remote = await api.githubRemote(path).catch(() => null);
        if (stopped) return;
        setOwners((previous) => ({ ...previous, [path]: remote?.owner ?? '' }));
      }
    })();
    return () => {
      stopped = true;
    };
  }, [pickerOpen, repositoryPaths]);
  const active = workspaces.filter((item) => item.paths.includes(snapshot.root));
  const grouped = new Set([...pinned, ...active.flatMap((item) => item.paths)]);
  // The last ones opened before this one, newest first.
  const recent = recentRepositories
    .filter((path) => path !== snapshot.root && !grouped.has(path))
    .slice(0, RECENT);
  recent.forEach((path) => grouped.add(path));
  const byOwner = new Map<string, { owner: string; paths: string[] }>();
  const otherPaths: string[] = [];
  for (const path of recentRepositories) {
    if (grouped.has(path)) continue;
    const owner = owners[path];
    if (!owner) {
      otherPaths.push(path);
      continue;
    }
    const key = owner.toLowerCase();
    if (!byOwner.has(key)) byOwner.set(key, { owner, paths: [] });
    byOwner.get(key)!.paths.push(path);
  }
  const groups = [
    { key: 'pinned', label: 'Pinned repositories', name: 'Pinned', paths: pinned },
    ...active.map((item) => ({
      key: `workspace ${item.name}`,
      label: `${item.name} workspace`,
      name: item.name as string | null,
      paths: item.paths.filter((path) => !pinned.includes(path)),
    })),
    { key: 'recent', label: 'Recent repositories', name: 'Recent', paths: recent },
    ...[...byOwner.values()]
      .sort((a, b) => a.owner.localeCompare(b.owner))
      .map(({ owner, paths }) => ({
        key: `owner ${owner.toLowerCase()}`,
        label: `${owner} repositories`,
        name: owner,
        paths,
      })),
    {
      key: 'others',
      label: 'Other repositories',
      name: 'Other repositories',
      paths: otherPaths,
    },
  ].filter((group) => group.paths.length);

  return (
    <div className="workspace-toolbar desktop-toolbar" ref={toolbar}>
      <details
        className="repo-picker"
        onToggle={(event) => setPickerOpen(event.currentTarget.open)}
      >
        <summary>
          {openingPath ? <Spinner size={18} /> : <FolderOpen size={18} />}
          <div>
            <small>{openingPath ? 'Opening repository' : 'Current repository'}</small>
            <strong>{repositoryName(openingPath ?? snapshot.root)}</strong>
          </div>
          <ChevronDown size={12} />
        </summary>
        <div className="menu-popover" ref={list}>
          <button onClick={() => void onOpen()}>Open repository…</button>
          <button onClick={onClone}>Clone repository…</button>
          <button onClick={onNew}>New repository…</button>
          {onWorkspaces && <button onClick={onWorkspaces}>Workspaces…</button>}
          {groups.map((group) => (
            <div key={group.key} className="repository-group" role="group" aria-label={group.label}>
              <hr className="menu-divider" />
              <small className="menu-group-label" data-slide={`group ${group.key}`}>
                {group.name ?? (groups.length > 1 ? 'Other repositories' : 'Repositories')}
              </small>
              {group.paths.map((path) => (
                <div
                  className="recent-menu-row"
                  key={path}
                  data-slide={path}
                  {...(group.key === 'pinned' ? pinRow(moveRepositoryPin) : undefined)}
                >
                  <button
                    className={`recent-menu-item${path === snapshot.root ? ' current' : ''}`}
                    aria-current={path === snapshot.root ? 'true' : undefined}
                    data-tooltip={displayPath(path)}
                    onClick={() => void onRecent(path)}
                    onContextMenu={onRepositoryMenu && ((event) => onRepositoryMenu(path, event))}
                  >
                    <span>{repositoryName(path)}</span>
                    {(path === snapshot.root
                      ? snapshot.files.length > 0
                      : remoteStatus[path]?.dirty) && <ChangesDot />}
                    {path === snapshot.root ? (
                      <SyncCounts
                        ahead={snapshot.ahead}
                        behind={snapshot.behind}
                        tags={countedTags}
                      />
                    ) : (
                      remoteStatus[path] && (
                        <SyncCounts
                          ahead={remoteStatus[path].ahead}
                          behind={remoteStatus[path].behind}
                        />
                      )
                    )}
                  </button>
                  <PinToggle
                    name={repositoryName(path)}
                    pinned={pinned.includes(path)}
                    onToggle={() => toggleRepositoryPin(path)}
                  />
                </div>
              ))}
            </div>
          ))}
        </div>
      </details>
      <div
        className={`branch-drop ${onDropOnBranch && !blocked ? 'accepts' : ''} ${dropping ? 'dropping' : ''} ${branchPull ? 'has-pull' : ''}`}
        onDragOver={(event) => {
          if (!onDropOnBranch || blocked || !readDrag(event.dataTransfer, true)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setDropping(true);
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(event) => {
          setDropping(false);
          const drop = readDrag(event.dataTransfer);
          if (!drop || blocked) return;
          event.preventDefault();
          onDropOnBranch?.(drop);
        }}
      >
        <BranchPicker
          snapshot={snapshot}
          disabled={blocked}
          onMutate={onMutate}
          onNewBranch={newBranch}
          onRefMenu={onRefMenu}
          onView={onView}
        />
        {branchPull && (
          <PullRequestBadge
            key={branchPull.pr.number}
            {...branchPull}
            onShow={() => onPullRequest(branchPull.pr.number)}
            onError={onError}
          />
        )}
      </div>
      <div className="sync-control">
        <button
          className="sync-primary"
          disabled={blocked || state.action === 'none'}
          aria-busy={!!progress}
          onClick={primary}
        >
          {progress ? <Spinner size={18} /> : <SyncIcon size={18} />}
          <div>
            <strong>{progress?.[0] ?? state.title}</strong>
            <small>{progressDetail ?? detail}</small>
          </div>
          {!progress && state.action !== 'none' && (
            <SyncCounts ahead={snapshot.ahead} behind={snapshot.behind} tags={countedTags} />
          )}
        </button>
        {progress && (
          <>
            <button
              className="sync-cancel"
              aria-label={`Cancel ${syncing.split(' ')[0]}`}
              data-tooltip={`Cancel ${syncing.split(' ')[0]}`}
              disabled={transfer.cancelling}
              onClick={() => void transfer.cancel()}
            >
              <X size={14} />
            </button>
            <TransferBar label={progress[0].replace('…', '')} progress={transfer.progress} />
          </>
        )}
        {finishing && !progress && (
          <div
            className="transfer-bar done"
            aria-hidden="true"
            style={{ '--reached': `${reached.current}%` } as CSSProperties}
          >
            <span />
          </div>
        )}
        <details className="sync-menu" hidden={!!progress}>
          <summary aria-label="Sync options">
            <ChevronDown size={13} />
          </summary>
          <div className="menu-popover">
            {!snapshot.upstream && snapshot.remotes.length > 1 && (
              <label className="sync-remote-label">
                Remote
                <ChoicePicker
                  label="Publish remote"
                  value={state.remote}
                  choices={snapshot.remotes.map((remote) => ({ value: remote, label: remote }))}
                  onChange={setPreferredRemote}
                />
              </label>
            )}
            <button disabled={blocked || !state.remote} onClick={fetch}>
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
              onClick={pull}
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
            {onForcePush && (
              <button
                disabled={blocked || !diverged}
                data-tooltip={
                  diverged
                    ? 'Replace the remote branch, only if it has not changed since your last fetch'
                    : 'Only needed when your branch and its upstream have diverged'
                }
                onClick={onForcePush}
              >
                Force push (with lease)…
              </button>
            )}
            {onCreatePullRequest && (
              <button
                disabled={!snapshot.upstream || onDefault}
                data-tooltip={
                  !snapshot.upstream
                    ? 'Publish the branch first'
                    : onDefault
                      ? 'Switch to a feature branch first'
                      : undefined
                }
                onClick={onCreatePullRequest}
              >
                Create pull request
              </button>
            )}
            <button disabled={blocked} onClick={stash}>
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
