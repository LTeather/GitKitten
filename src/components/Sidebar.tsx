import {
  GitBranch,
  GitPullRequest,
  Tag,
  Archive,
  ChevronDown,
  Plus,
  FolderGit2,
  Github,
  Circle,
  Trash2,
  GitMerge,
  GitBranchPlus,
} from 'lucide-react';
import { shortRef, type Mutation, type Reference, type Snapshot } from '../types';

interface Props {
  snapshot: Snapshot;
  reference: string;
  busy: boolean;
  onReference: (reference: string) => void;
  onMutate: (request: Mutation) => Promise<boolean>;
  onInput: (action: string, title: string, placeholder: string) => void;
  onConfirm: (title: string, message: string, request: Mutation) => void;
  onGitHub: () => void;
}

export function Sidebar({
  snapshot,
  reference,
  busy,
  onReference,
  onMutate,
  onInput,
  onConfirm,
  onGitHub,
}: Props) {
  const local = snapshot.references.filter((ref) => ref.name.startsWith('refs/heads/'));
  const remote = snapshot.references.filter((ref) => ref.name.startsWith('refs/remotes/'));
  const tags = snapshot.references.filter((ref) => ref.name.startsWith('refs/tags/'));

  const branchRow = (ref: Reference, isRemote: boolean) => (
    <div
      className={`branch-row ${reference === ref.name ? 'active' : ''}`}
      key={ref.name}
      onContextMenu={(event) => {
        event.preventDefault();
        onReference(ref.name);
      }}
    >
      <button
        className="branch-name"
        title={`Filter history: ${shortRef(ref.name)}`}
        onClick={() => onReference(ref.name)}
      >
        <GitBranch size={14} />
        <span>{shortRef(ref.name)}</span>
        {ref.current && <i className="status-dot" />}
      </button>
      <details className="row-menu">
        <summary aria-label={`Actions for ${shortRef(ref.name)}`}>···</summary>
        <div className="menu-popover">
          {!isRemote && !ref.current && (
            <button
              disabled={busy || !!snapshot.operation}
              onClick={() => void onMutate({ action: 'checkout', value: shortRef(ref.name) })}
            >
              Check out branch
            </button>
          )}
          {isRemote && !ref.name.endsWith('/HEAD') && (
            <button
              disabled={busy || !!snapshot.operation}
              onClick={() => void onMutate({ action: 'checkout_remote', value: ref.name })}
            >
              Check out tracking branch
            </button>
          )}
          {!ref.current && (
            <button
              disabled={busy || !!snapshot.operation}
              onClick={() =>
                onConfirm('Merge branch?', `Merge ${shortRef(ref.name)} into ${snapshot.branch}?`, {
                  action: 'merge',
                  value: ref.name,
                })
              }
            >
              <GitMerge size={14} /> Merge into current
            </button>
          )}
          {!ref.current && !ref.name.endsWith('/HEAD') && (
            <button
              disabled={busy || !!snapshot.operation || snapshot.branch === 'Detached HEAD'}
              title={
                snapshot.branch === 'Detached HEAD' ? 'Check out a branch to rebase it' : undefined
              }
              onClick={() =>
                onConfirm(
                  'Rebase current branch?',
                  `Replay ${snapshot.branch}'s commits on top of ${shortRef(ref.name)}? This rewrites ${snapshot.branch}'s history and flattens any merge commits on it. If ${snapshot.branch} was already pushed, the next push will be rejected; GitKitten does not force-push.`,
                  { action: 'rebase', value: ref.name },
                )
              }
            >
              <GitBranchPlus size={14} /> Rebase current onto this
            </button>
          )}
          {!isRemote && !ref.current && (
            <>
              <button
                disabled={busy}
                onClick={() =>
                  onConfirm(
                    'Delete branch?',
                    `Delete local branch ${shortRef(ref.name)}? Git will refuse if it contains unmerged commits.`,
                    { action: 'branch_delete', value: shortRef(ref.name) },
                  )
                }
              >
                Delete branch
              </button>
              <button
                className="danger-text"
                disabled={busy}
                onClick={() =>
                  onConfirm(
                    'Delete unmerged branch?',
                    `Force-delete ${shortRef(ref.name)} including its reference to unmerged commits?`,
                    { action: 'branch_delete', value: shortRef(ref.name), force: true },
                  )
                }
              >
                Force-delete branch…
              </button>
            </>
          )}
        </div>
      </details>
    </div>
  );

  return (
    <aside className="sidebar">
      <div className="sidebar-heading">REPOSITORY</div>
      <button className={`nav-item ${!reference ? 'active' : ''}`} onClick={() => onReference('')}>
        <FolderGit2 size={16} />
        All history<span className="badge">{local.length}</span>
      </button>
      <button className="nav-item" onClick={onGitHub}>
        <GitPullRequest size={16} />
        Pull requests
        <Github size={13} className="muted" />
      </button>
      <div className="sidebar-section">
        <div className="section-heading">
          <span>
            <ChevronDown size={12} />
            LOCAL BRANCHES
          </span>
          <button
            title="New branch"
            disabled={busy || !!snapshot.operation}
            onClick={() => onInput('branch_create', 'Create branch', 'feature/my-branch')}
          >
            <Plus size={14} />
          </button>
        </div>
        {local.map((ref) => branchRow(ref, false))}
      </div>
      <div className="sidebar-section">
        <div className="section-heading">
          <span>
            <ChevronDown size={12} />
            REMOTES
          </span>
        </div>
        {remote.length ? (
          remote.map((ref) => branchRow(ref, true))
        ) : (
          <p className="subtle-empty">No remote branches</p>
        )}
      </div>
      <div className="sidebar-section">
        <div className="section-heading">
          <span>
            <Tag size={12} />
            TAGS
          </span>
          <button
            title="Create tag at HEAD"
            disabled={busy || !!snapshot.operation}
            onClick={() => onInput('tag_create', 'Create tag at HEAD', 'v1.0.0')}
          >
            <Plus size={14} />
          </button>
        </div>
        {tags.map((ref) => (
          <div className="branch-row" key={ref.name}>
            <button className="branch-name" onClick={() => onReference(ref.name)}>
              <Tag size={13} />
              <span>{shortRef(ref.name)}</span>
            </button>
            <button
              title="Delete tag"
              disabled={busy}
              onClick={() =>
                onConfirm('Delete local tag?', `Delete ${shortRef(ref.name)} locally?`, {
                  action: 'tag_delete',
                  value: shortRef(ref.name),
                })
              }
            >
              <Trash2 size={12} />
            </button>
          </div>
        ))}
        {!tags.length && <p className="subtle-empty">No tags yet</p>}
      </div>
      <div className="sidebar-section">
        <div className="section-heading">
          <span>
            <Archive size={12} />
            STASHES
          </span>
          <button
            title="Stash changes including untracked files"
            disabled={busy || !!snapshot.operation}
            onClick={() => onInput('stash_save', 'Stash changes', 'A note for later')}
          >
            <Plus size={14} />
          </button>
        </div>
        {snapshot.stashes.map((stash) => (
          <details className="stash-row" key={stash.name}>
            <summary>
              <Archive size={13} />
              <span title={stash.message}>{stash.message}</span>
            </summary>
            <div className="button-row">
              <button
                disabled={busy}
                onClick={() => void onMutate({ action: 'stash_apply', value: stash.name })}
              >
                Apply
              </button>
              <button
                disabled={busy}
                onClick={() => void onMutate({ action: 'stash_pop', value: stash.name })}
              >
                Pop
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  onConfirm('Drop stash?', `Permanently drop ${stash.name}: ${stash.message}?`, {
                    action: 'stash_drop',
                    value: stash.name,
                  })
                }
              >
                Drop
              </button>
            </div>
          </details>
        ))}
        {!snapshot.stashes.length && <p className="subtle-empty">Nothing tucked away</p>}
      </div>
      <div className="sidebar-bottom">
        <Circle size={12} />
        Local-first. Yours to keep.
      </div>
    </aside>
  );
}
