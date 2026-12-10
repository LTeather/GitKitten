import { commitDrop, startDrag } from '../dragging';
import { useSlide } from '../hooks/useSlide';
import { Fold } from './Fold';
import { defaultFirst } from '../branches';
import { pinnedFirst, usePins } from '../pins';
import {
  GitBranch,
  Pin,
  Brush,
  GitPullRequest,
  Rocket,
  CircleDot,
  CirclePlay,
  Tag,
  Archive,
  ChevronDown,
  Plus,
  FolderGit2,
  FolderTree,
  FileDiff,
  LifeBuoy,
  Github,
  Trash2,
  ShieldAlert,
  ChartColumn,
} from 'lucide-react';
import type { GitHubTab } from './GitHubPanel';
import { useState, type MouseEvent, type ReactNode } from 'react';
import { shortRef, type Mutation, type Reference, type Snapshot } from '../types';

interface Props {
  snapshot: Snapshot;
  reference: string;
  busy: boolean;
  onReference: (reference: string) => void;
  /** Opens the branch or tag menu, from a right-click or the row's menu button. */
  onRefMenu: (ref: Reference, event: MouseEvent<HTMLElement>) => void;
  /** A commit dragged onto a local branch, to cherry-pick it there. */
  onDropCommit?: (ref: Reference, drop: { oid: string; label: string }) => void;
  onStash: (name: string) => void;
  onInput: (action: string, title: string, placeholder: string) => void;
  onConfirm: (title: string, message: string, request: Mutation) => void;
  onGitHub: (tab: GitHubTab) => void;
  onRemotes?: () => void;
  onLinked?: () => void;
  onApplyPatch?: () => void;
  /** Find commits no branch has any more, as after a reset. */
  onRecover?: () => void;
  /** Commit activity and contributors over the loaded history. */
  onInsights?: () => void;
  /** Choose merged and abandoned local branches to delete. */
  onCleanup?: () => void;
}

type SectionId = 'local' | 'remotes' | 'tags' | 'stashes';
const COLLAPSED_KEY = 'gitkitten.sidebar.collapsed';

function readCollapsed(): SectionId[] {
  try {
    const value = JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function Section({
  id,
  label,
  count,
  collapsed,
  onToggle,
  action,
  children,
}: {
  id: SectionId;
  label: string;
  count: number;
  collapsed: boolean;
  onToggle: (id: SectionId) => void;
  action?: ReactNode;
  children: ReactNode;
}) {
  const body = `sidebar-section-${id}`;
  return (
    <div className={`sidebar-section${collapsed ? ' collapsed' : ''}`}>
      <div className="section-heading">
        <button
          className="section-toggle"
          aria-expanded={!collapsed}
          aria-controls={body}
          onClick={() => onToggle(id)}
        >
          <ChevronDown size={12} className="section-chevron" />
          {label}
          <b>{count}</b>
        </button>
        {action}
      </div>
      <Fold id={body} open={!collapsed}>
        {children}
      </Fold>
    </div>
  );
}

export function Sidebar({
  snapshot,
  reference,
  busy,
  onReference,
  onRefMenu,
  onDropCommit,
  onStash,
  onInput,
  onConfirm,
  onGitHub,
  onRemotes,
  onLinked,
  onApplyPatch,
  onRecover,
  onInsights,
  onCleanup,
}: Props) {
  const pins = usePins().branches[snapshot.root] ?? [];
  const list = useSlide<HTMLElement>(JSON.stringify(pins), snapshot.root);
  // Pinned branches and then the default branch lead each list, so they are easy to find.
  const listed = (prefix: string) =>
    pinnedFirst(
      defaultFirst(
        snapshot.references.filter((ref) => ref.name.startsWith(prefix)),
        snapshot,
      ),
      pins,
      (ref) => ref.name,
    );
  const local = listed('refs/heads/');
  const remote = listed('refs/remotes/');
  const tags = snapshot.references.filter((ref) => ref.name.startsWith('refs/tags/'));
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = (id: SectionId) =>
    setCollapsed((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
      } catch {
        // Collapsed sections are a convenience; ignore unavailable storage.
      }
      return next;
    });
  const section = (id: SectionId) => ({
    id,
    collapsed: collapsed.includes(id),
    onToggle: toggle,
  });

  const branchRow = (ref: Reference) => (
    <div
      className={`branch-row ${reference === ref.name ? 'active' : ''}${onDropCommit && !busy && ref.name.startsWith('refs/heads/') ? ' takes-commit' : ''}`}
      key={ref.name}
      data-slide={ref.name}
      onContextMenu={(event) => onRefMenu(ref, event)}
      draggable={!ref.current && !ref.name.endsWith('/HEAD')}
      onDragStart={(event) => startDrag(event.dataTransfer, { kind: 'ref', name: ref.name })}
      {...(onDropCommit && !busy && ref.name.startsWith('refs/heads/')
        ? commitDrop((drop) => onDropCommit(ref, drop))
        : undefined)}
    >
      <button
        className="branch-name"
        data-tooltip={
          ref.name.startsWith('refs/heads/')
            ? `Filter history: ${shortRef(ref.name)} · drag onto the current branch to merge, or drop a commit here to cherry-pick it`
            : `Filter history: ${shortRef(ref.name)} · drag onto the current branch to merge`
        }
        onClick={() => onReference(ref.name)}
      >
        <GitBranch size={14} />
        <span>{shortRef(ref.name)}</span>
        {pins.includes(ref.name) && <Pin size={11} className="pinned-mark" aria-label="Pinned" />}
        {ref.current && <i className="status-dot" />}
      </button>
      <button
        className="row-menu-button"
        aria-label={`Actions for ${shortRef(ref.name)}`}
        aria-haspopup="menu"
        onClick={(event) => onRefMenu(ref, event)}
      >
        ···
      </button>
    </div>
  );

  return (
    <aside className="sidebar" ref={list}>
      <div className="sidebar-heading">REPOSITORY</div>
      <button className="nav-item" onClick={() => onGitHub('pulls')}>
        <GitPullRequest size={16} />
        Pull requests
        <Github size={13} className="muted" />
      </button>
      <button className="nav-item" onClick={() => onGitHub('issues')}>
        <CircleDot size={16} />
        View issues
        <Github size={13} className="muted" />
      </button>
      <button className="nav-item" onClick={() => onGitHub('actions')}>
        <CirclePlay size={16} />
        View actions
        <Github size={13} className="muted" />
      </button>
      <button className="nav-item" onClick={() => onGitHub('releases')}>
        <Rocket size={16} />
        View releases
        <Github size={13} className="muted" />
      </button>
      <button className="nav-item" onClick={() => onGitHub('security')}>
        <ShieldAlert size={16} />
        View security alerts
        <Github size={13} className="muted" />
      </button>
      {onLinked && (
        <button className="nav-item" onClick={onLinked}>
          <FolderTree size={16} />
          Worktrees &amp; submodules
        </button>
      )}
      {onApplyPatch && (
        <button className="nav-item" onClick={onApplyPatch}>
          <FileDiff size={16} />
          Apply patch…
        </button>
      )}
      {onRecover && (
        <button className="nav-item" onClick={onRecover}>
          <LifeBuoy size={16} />
          Recover lost commits…
        </button>
      )}
      {onInsights && (
        <button className="nav-item" onClick={onInsights}>
          <ChartColumn size={16} />
          Repository insights…
        </button>
      )}
      <Section
        {...section('local')}
        label="LOCAL BRANCHES"
        count={local.length}
        action={
          <>
            {onCleanup && (
              <button
                data-tooltip="Clean up merged branches"
                aria-label="Clean up branches"
                disabled={busy || !!snapshot.operation}
                onClick={onCleanup}
              >
                <Brush size={13} />
              </button>
            )}
            <button
              data-tooltip="New branch"
              aria-label="New branch"
              disabled={busy || !!snapshot.operation}
              onClick={() => onInput('branch_create', 'Create branch', 'feature/my-branch')}
            >
              <Plus size={14} />
            </button>
          </>
        }
      >
        <div className={`branch-row ${!reference ? 'active' : ''}`}>
          <button
            className="branch-name"
            data-tooltip="Show the history of every branch and tag"
            onClick={() => onReference('')}
          >
            <FolderGit2 size={14} />
            <span>All history</span>
          </button>
        </div>
        {local.map((ref) => branchRow(ref))}
      </Section>
      <Section
        {...section('remotes')}
        label="REMOTES"
        count={remote.length}
        action={
          onRemotes && (
            <button data-tooltip="Manage remotes" aria-label="Manage remotes" onClick={onRemotes}>
              <Plus size={14} />
            </button>
          )
        }
      >
        {remote.length ? (
          remote.map((ref) => branchRow(ref))
        ) : (
          <p className="subtle-empty">No remote branches</p>
        )}
      </Section>
      <Section
        {...section('tags')}
        label="TAGS"
        count={tags.length}
        action={
          <button
            data-tooltip="Create tag at HEAD"
            aria-label="Create tag at HEAD"
            disabled={busy || !!snapshot.operation}
            onClick={() => onInput('tag_create', 'Create tag at HEAD', 'v1.0.0')}
          >
            <Plus size={14} />
          </button>
        }
      >
        {tags.map((ref) => (
          <div
            className="branch-row"
            key={ref.name}
            onContextMenu={(event) => onRefMenu(ref, event)}
          >
            <button className="branch-name" onClick={() => onReference(ref.name)}>
              <Tag size={13} />
              <span>{shortRef(ref.name)}</span>
            </button>
            <button
              data-tooltip="Delete tag"
              aria-label="Delete tag"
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
      </Section>
      <Section
        {...section('stashes')}
        label="STASHES"
        count={snapshot.stashes.length}
        action={
          <button
            data-tooltip="Stash changes including untracked files"
            aria-label="Stash changes including untracked files"
            disabled={busy || !!snapshot.operation}
            onClick={() => onInput('stash_save', 'Stash changes', 'A note for later')}
          >
            <Plus size={14} />
          </button>
        }
      >
        {snapshot.stashes.map((stash) => (
          <button className="stash-row" key={stash.name} onClick={() => onStash(stash.name)}>
            <Archive size={13} />
            <span data-tooltip={stash.message}>{stash.message}</span>
          </button>
        ))}
        {!snapshot.stashes.length && <p className="subtle-empty">Nothing tucked away</p>}
      </Section>
    </aside>
  );
}
