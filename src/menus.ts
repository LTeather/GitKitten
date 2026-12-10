// Right-click menus for branches, tags and commits. Items are plain data so
// the rules (what is offered, and why something is unavailable) are testable.
import type { MenuItem } from './components/ContextMenu';
import type { GitHubRemote } from './github';
import { repositoryUrl } from './markdown';
import { isHidden } from './hiddenRefs';
import {
  isConflicted,
  shortRef,
  type Commit,
  type Mutation,
  type Reference,
  type Snapshot,
} from './types';

export interface MenuActions {
  mutate: (request: Mutation) => void;
  confirm: (title: string, message: string, request: Mutation) => void;
  input: (action: string, title: string, placeholder: string, base?: string) => void;
  showHistory: (reference: string) => void;
  copy: (text: string, what: string) => void;
  viewOnGitHub: (oid: string) => void;
  undoCommit: (commit: Commit) => void;
  /** Put the commit box into amend mode for this commit. */
  amendCommit: (commit: Commit) => void;
  /** Show what `head` has that `base` lacks; without `head`, the working files.
   * `direct` compares from `base` itself rather than from the merge base. */
  compare: (base: string, head: string | null, direct?: boolean) => void;
  /** Edit the message of an unpushed commit on the current branch. */
  rewordCommit: (commit: Commit) => void;
  /** Ask for a new name for a local branch. */
  rename: (branch: string) => void;
  /** Ask before deleting a local branch, and offer to delete it on its remote too. */
  deleteBranch: (branch: Reference) => void;
  /** Squash, reorder or drop the commits from this one to the branch tip. */
  rewriteCommits?: (commit: Commit) => void;
  /** Open the new pull request form for the current branch. */
  createPullRequest?: () => void;
  /** Choose a branch to copy commits to, oldest first, as GitHub Desktop does. */
  cherryPick?: (commits: Commit[]) => void;
  /** Copy a commit as a `git format-patch` patch. */
  copyPatch?: (commit: Commit) => void;
  /** Add the changes ticked for the next commit to an earlier one. */
  addChanges?: { files: number; start: (commit: Commit) => void };
  /** Leave references out of the graph of all branches, or show them again. */
  hidden?: {
    names: string[];
    toggle: (name: string) => void;
    hideRemote: (remote: string) => void;
  };
  /** Keep a branch at the top of its lists, or stop doing so. */
  pins?: {
    names: string[];
    toggle: (name: string) => void;
    /** Put a pin in the place of another. */
    move: (name: string, target: string) => void;
  };
}

export interface RepositoryMenu {
  /** The pinned repositories in order, with this one if it is pinned. */
  pins: string[];
  path: string;
  editorName: string;
  /** Why its folder cannot be opened, or the repository removed, right now. */
  openDisabled: string | false;
  removeDisabled: string | false;
  togglePin: () => void;
  movePin: (target: string) => void;
  copyPath: () => void;
  open: (action: 'reveal' | 'editor') => void;
  remove: () => void;
}

/** Moves a pinned item past its neighbours in `names`. */
function movePinItems(names: string[], name: string, move: (target: string) => void): MenuItem[] {
  const index = names.indexOf(name);
  if (index < 0) return [];
  return [
    { label: 'Move pin up', target: names[index - 1] },
    { label: 'Move pin down', target: names[index + 1] },
  ].flatMap(({ label, target }) => (target ? [{ label, onSelect: () => move(target) }] : []));
}

/** The menu of a repository in the app's lists. */
export function repositoryMenu(menu: RepositoryMenu): MenuItem[] {
  return [
    {
      label: menu.pins.includes(menu.path) ? 'Unpin' : 'Pin to the top',
      onSelect: menu.togglePin,
    },
    ...movePinItems(menu.pins, menu.path, menu.movePin),
    { label: 'Copy path', onSelect: menu.copyPath },
    {
      label: 'Show in file manager',
      disabled: menu.openDisabled,
      onSelect: () => menu.open('reveal'),
    },
    {
      label: `Open in ${menu.editorName}`,
      disabled: menu.openDisabled,
      onSelect: () => menu.open('editor'),
    },
    'separator',
    { label: 'Remove from GitKitten', disabled: menu.removeDisabled, onSelect: menu.remove },
  ];
}

const DETACHED = 'Detached HEAD';

function blocked(snapshot: Snapshot, busy: boolean): string | false {
  if (busy) return 'Wait for the current action to finish.';
  if (snapshot.operation) return `Finish or abort the ${snapshot.operation} first.`;
  return false;
}

export function refMenu(
  ref: Reference,
  snapshot: Snapshot,
  busy: boolean,
  actions: MenuActions,
): MenuItem[] {
  const name = shortRef(ref.name);
  const kind = ref.name.startsWith('refs/tags/')
    ? 'tag'
    : ref.name.startsWith('refs/remotes/')
      ? 'remote'
      : 'local';
  const current = snapshot.branch;
  const detached = current === DETACHED;
  const unavailable = blocked(snapshot, busy);
  const symbolic = ref.name.endsWith('/HEAD');
  const items: MenuItem[] = [];

  if (kind === 'local' && !ref.current)
    items.push({
      label: `Check out ${name}`,
      disabled: unavailable,
      onSelect: () => actions.mutate({ action: 'checkout', value: name }),
    });
  if (kind === 'remote' && !symbolic)
    items.push({
      label: 'Check out as a local branch',
      disabled:
        unavailable ||
        (snapshot.references.some(
          (item) => item.name === `refs/heads/${name.split('/').slice(1).join('/')}`,
        ) &&
          'A local branch with this name already exists. Check that out instead.'),
      onSelect: () => actions.mutate({ action: 'checkout_remote', value: ref.name }),
    });
  if (!ref.current && !symbolic) {
    items.push({
      label: `Merge ${name} into ${current}…`,
      disabled: unavailable,
      onSelect: () =>
        actions.confirm('Merge branch?', `Merge ${name} into ${current}?`, {
          action: 'merge',
          value: ref.name,
        }),
    });
    items.push({
      label: detached ? 'Rebase current branch onto this…' : `Rebase ${current} onto ${name}…`,
      disabled: unavailable || (detached && 'Check out a branch to rebase it.'),
      onSelect: () =>
        actions.confirm(
          'Rebase current branch?',
          `Replay ${current}'s commits on top of ${name}? This rewrites ${current}'s history; merge commits are kept. If ${current} was already pushed, a normal push will be rejected; use Force push (with lease) from the sync menu if you mean to replace it.`,
          { action: 'rebase', value: ref.name },
        ),
    });
  }
  if (items.length) items.push('separator');
  const hidden = actions.hidden;
  const remoteName = kind === 'remote' ? ref.name.split('/')[2] : '';
  items.push(
    { label: 'Show history', onSelect: () => actions.showHistory(ref.name) },
    ...(hidden && !ref.current && !symbolic
      ? isHidden(hidden.names, ref.name)
        ? [
            {
              label: 'Show in graph',
              disabled:
                !hidden.names.includes(ref.name) &&
                `All of ${remoteName}'s branches are hidden. Show them from the history's header.`,
              onSelect: () => hidden.toggle(ref.name),
            },
          ]
        : [
            { label: 'Hide in graph', onSelect: () => hidden.toggle(ref.name) },
            ...(kind === 'remote'
              ? [
                  {
                    label: `Hide all of ${remoteName}'s branches`,
                    onSelect: () => hidden.hideRemote(remoteName),
                  },
                ]
              : []),
          ]
      : []),
    ...(!ref.current && !symbolic && !detached
      ? [
          {
            label: `Compare with ${current}`,
            // A tag is a point in the past: show what the branch changed since then.
            onSelect: () =>
              kind === 'tag'
                ? actions.compare(ref.name, `refs/heads/${current}`, true)
                : actions.compare(`refs/heads/${current}`, ref.name),
          },
        ]
      : []),
    {
      label: `Create branch from ${name}…`,
      disabled: unavailable,
      onSelect: () =>
        actions.input('branch_create', `Create branch from ${name}`, 'feature/my-branch', ref.oid),
    },
    ...(kind === 'local' && ref.current && actions.createPullRequest
      ? [
          {
            label: 'Create pull request…',
            disabled:
              (!snapshot.upstream && 'Publish the branch first.') ||
              (name === (snapshot.defaultBranch ?? 'main') &&
                'This is the default branch. Create a pull request from a feature branch.'),
            onSelect: () => actions.createPullRequest!(),
          },
        ]
      : []),
    ...(kind === 'local'
      ? [
          {
            label: 'Rename…',
            disabled: unavailable,
            onSelect: () => actions.rename(name),
          },
        ]
      : []),
    ...(kind !== 'tag' && !ref.name.endsWith('/HEAD') && actions.pins
      ? [
          {
            label: actions.pins.names.includes(ref.name) ? 'Unpin branch' : 'Pin branch',
            onSelect: () => actions.pins!.toggle(ref.name),
          },
          // Past the next one of its kind: the sidebar lists local and remote apart.
          ...movePinItems(
            actions.pins.names.filter(
              (name) =>
                name.startsWith(kind === 'local' ? 'refs/heads/' : 'refs/remotes/') &&
                snapshot.references.some((other) => other.name === name),
            ),
            ref.name,
            (target) => actions.pins!.move(ref.name, target),
          ),
        ]
      : []),
    {
      label: kind === 'tag' ? 'Copy tag name' : 'Copy branch name',
      onSelect: () => actions.copy(name, kind === 'tag' ? 'tag name' : 'branch name'),
    },
  );
  if (kind === 'local' && !ref.current)
    items.push('separator', {
      label: 'Delete branch…',
      danger: true,
      disabled: busy && 'Wait for the current action to finish.',
      onSelect: () => actions.deleteBranch(ref),
    });
  const remote =
    kind === 'remote' && !symbolic
      ? snapshot.remotes
          .filter((remote) => ref.name.startsWith(`refs/remotes/${remote}/`))
          .sort((a, b) => b.length - a.length)[0]
      : undefined;
  if (remote) {
    const branch = ref.name.slice(`refs/remotes/${remote}/`.length);
    items.push('separator', {
      label: `Delete branch on ${remote}…`,
      danger: true,
      disabled: unavailable,
      onSelect: () =>
        actions.confirm(
          'Delete remote branch?',
          `Delete ${branch} from ${remote}? This removes it for everyone using ${remote}. Local branches are kept, and any open pull request from it will be closed.`,
          { action: 'remote_branch_delete', value: ref.name },
        ),
    });
  }
  if (kind === 'tag') {
    // Tags are pushed to and removed from origin, or the only remote.
    const remote = snapshot.remotes.includes('origin')
      ? 'origin'
      : snapshot.remotes.length === 1
        ? snapshot.remotes[0]
        : null;
    const noRemote = !remote && 'Add a remote named origin to share tags.';
    items.push(
      'separator',
      {
        label: `Push tag to ${remote ?? 'origin'}`,
        disabled: unavailable || noRemote,
        onSelect: () => actions.mutate({ action: 'tag_push', value: name, target: remote! }),
      },
      {
        label: `Delete tag on ${remote ?? 'origin'}…`,
        danger: true,
        disabled: unavailable || noRemote,
        onSelect: () =>
          actions.confirm(
            'Delete remote tag?',
            `Delete the tag ${name} from ${remote}? This removes it for everyone using ${remote}. Your local tag is kept.`,
            { action: 'tag_remote_delete', value: name, target: remote! },
          ),
      },
    );
  }
  if (kind === 'tag')
    items.push('separator', {
      label: 'Delete tag…',
      danger: true,
      disabled: busy && 'Wait for the current action to finish.',
      onSelect: () =>
        actions.confirm('Delete tag?', `Delete the local tag ${name}?`, {
          action: 'tag_delete',
          value: name,
        }),
    });
  return items;
}

/**
 * Why a commit cannot be undone, or false if it can. The backend makes the
 * final check; this catches what the snapshot can show.
 */
export function undoBlocker(
  commit: Commit,
  snapshot: Snapshot,
  verb: 'undone' | 'amended' = 'undone',
): string | false {
  const tip = snapshot.references.some((ref) => ref.current && ref.oid === commit.oid);
  const pushed =
    (!!snapshot.upstream && snapshot.ahead === 0) ||
    snapshot.references.some(
      (ref) => ref.name.startsWith('refs/remotes/') && ref.oid === commit.oid,
    );
  if (!tip) return `Only the latest commit on the current branch can be ${verb}.`;
  if (commit.parents.length > 1)
    return `Merge commits cannot be ${verb}. Revert the merge instead.`;
  if (!commit.parents.length) return `The first commit in a repository cannot be ${verb}.`;
  if (pushed) return 'This commit has already been pushed. Revert it instead.';
  return false;
}

/**
 * Why `commit`'s message cannot be edited, or false if it can: it must be in
 * the current branch's history. Pushed commits can be edited after the user
 * confirms (see `isPushed`); the backend checks again.
 */
export function rewordBlocker(
  commit: Commit,
  snapshot: Snapshot,
  history: Commit[],
): string | false {
  const tip = snapshot.references.find((ref) => ref.current)?.oid;
  if (!tip) return 'Check out a branch to edit its commits.';
  const byOid = new Map(history.map((item) => [item.oid, item]));
  const seen = new Set<string>();
  for (const queue = [tip]; queue.length; ) {
    const oid = queue.pop()!;
    if (seen.has(oid)) continue;
    seen.add(oid);
    queue.push(...(byOid.get(oid)?.parents ?? []));
  }
  if (!seen.has(commit.oid)) return "Only commits in the current branch's history can be edited.";
  return false;
}

/**
 * Why the ticked changes cannot be added to `commit`, or false if they can: it must
 * be an unpushed commit of the current branch. The backend checks again, and that
 * the changes fit.
 */
export function addChangesBlocker(
  commit: Commit,
  snapshot: Snapshot,
  history: Commit[],
  files: number,
): string | false {
  if (snapshot.files.some(isConflicted)) return 'Resolve conflicts first.';
  if (!files) return 'Tick the changes to add in the Changes list first.';
  // Without a remote nothing has been pushed, and nothing is listed as unpushed.
  if (snapshot.remotes.length && isPushed(commit, snapshot))
    return 'This commit has already been pushed. Make a new commit instead.';
  return rewordBlocker(commit, snapshot, history);
}

/** Whether a remote branch already has this commit, so rewriting it needs a force push. */
export const isPushed = (commit: Commit, snapshot: Snapshot) =>
  !snapshot.unpushed.includes(commit.oid);

/** The most commits one rewrite may plan; the backend has the same limit. */
export const REWRITE_LIMIT = 500;

/**
 * The commits from `commit` to the current branch's tip, oldest first, following
 * first parents; null when `commit` is not on that line or history is missing.
 */
export function rewriteRange(
  commit: Commit,
  snapshot: Snapshot,
  history: Commit[],
): Commit[] | null {
  const byOid = new Map(history.map((item) => [item.oid, item]));
  const range: Commit[] = [];
  let oid = snapshot.references.find((ref) => ref.current)?.oid;
  while (oid) {
    const item = byOid.get(oid);
    if (!item) return null;
    range.push(item);
    if (oid === commit.oid) return range.reverse();
    oid = item.parents[0];
  }
  return null;
}

/**
 * Why the commits from `commit` to the tip cannot be squashed, reordered or
 * dropped, or false if they can: `commit` must be on the branch's first-parent
 * line with a parent to replay onto, and the working tree clean. Merges on
 * the way are kept; pushed commits need confirmation. The backend checks again.
 */
export function rewriteBlocker(
  commit: Commit,
  snapshot: Snapshot,
  history: Commit[],
): string | false {
  if (!snapshot.references.some((ref) => ref.current))
    return 'Check out a branch to rewrite its commits.';
  if (!commit.parents.length) return 'The first commit in a repository cannot be rewritten.';
  if (commit.parents.length > 1) return 'Start from a commit that is not a merge.';
  if (snapshot.files.length) return 'Commit or stash your changes first.';
  const range = rewriteRange(commit, snapshot, history);
  if (!range) return "Only commits on the current branch's own line can be rewritten.";
  if (range.length > REWRITE_LIMIT)
    return `Rewrite at most ${REWRITE_LIMIT} commits at a time: start from a later commit.`;
  return false;
}

/**
 * Why the branch cannot be reset to `commit`, or false if it can: the commit
 * must be in the branch's history, and every commit that would leave the branch
 * (all ancestors of the tip that are not ancestors of `commit`, including those
 * a merge brought in) must be unpushed. The backend checks again.
 */
export function resetBlocker(
  commit: Commit,
  snapshot: Snapshot,
  history: Commit[],
): string | false {
  const tip = snapshot.references.find((ref) => ref.current)?.oid;
  if (!tip) return 'Check out a branch to reset it.';
  if (tip === commit.oid) return 'This is already the latest commit.';
  const byOid = new Map(history.map((item) => [item.oid, item]));
  const ancestors = (start: string) => {
    const seen = new Set<string>();
    for (const queue = [start]; queue.length; ) {
      const oid = queue.pop()!;
      if (seen.has(oid)) continue;
      seen.add(oid);
      queue.push(...(byOid.get(oid)?.parents ?? []));
    }
    return seen;
  };
  const fromTip = ancestors(tip);
  if (!fromTip.has(commit.oid))
    return "Only commits in the current branch's history can be reset to.";
  const kept = ancestors(commit.oid);
  const unpushed = new Set(snapshot.unpushed);
  const leaving = [...fromTip].filter((oid) => !kept.has(oid));
  return leaving.every((oid) => unpushed.has(oid))
    ? false
    : 'Later commits have already been pushed. Revert them instead.';
}

export function commitMenu(
  commit: Commit,
  snapshot: Snapshot,
  busy: boolean,
  actions: MenuActions,
  history: Commit[] = [],
): MenuItem[] {
  const short = commit.oid.slice(0, 7);
  const label = `${short} “${commit.subject}”`;
  const merge = commit.parents.length > 1;
  const tip = snapshot.references.some((ref) => ref.current && ref.oid === commit.oid);
  const tags = snapshot.references
    .filter((ref) => ref.name.startsWith('refs/tags/') && ref.oid === commit.oid)
    .map((ref) => shortRef(ref.name));
  const unavailable = blocked(snapshot, busy);
  const branch = snapshot.branch;
  return [
    {
      label: 'Undo commit',
      disabled: unavailable || undoBlocker(commit, snapshot),
      onSelect: () => actions.undoCommit(commit),
    },
    {
      label: 'Amend commit…',
      disabled: unavailable || undoBlocker(commit, snapshot, 'amended'),
      onSelect: () => actions.amendCommit(commit),
    },
    {
      label: 'Edit message…',
      disabled: unavailable || rewordBlocker(commit, snapshot, history),
      onSelect: () => actions.rewordCommit(commit),
    },
    ...(actions.addChanges
      ? [
          {
            label: 'Add selected changes to this commit…',
            disabled:
              unavailable || addChangesBlocker(commit, snapshot, history, actions.addChanges.files),
            onSelect: () => actions.addChanges!.start(commit),
          },
        ]
      : []),
    ...(actions.rewriteCommits
      ? [
          {
            label: 'Squash, reorder or drop…',
            disabled: unavailable || rewriteBlocker(commit, snapshot, history),
            onSelect: () => actions.rewriteCommits!(commit),
          },
        ]
      : []),
    {
      label: 'Reset to this commit…',
      disabled: unavailable || resetBlocker(commit, snapshot, history),
      onSelect: () =>
        actions.confirm(
          `Reset ${branch} to ${short}?`,
          `Move ${branch} back to ${label}. The later commits leave the branch, but none of their changes are lost: they stay in your working changes, ready to commit again.`,
          { action: 'reset_to', value: commit.oid },
        ),
    },
    'separator',
    {
      label: 'Create branch from commit…',
      disabled: unavailable,
      onSelect: () =>
        actions.input(
          'branch_create',
          `Create branch from ${short}`,
          'feature/my-branch',
          commit.oid,
        ),
    },
    {
      label: 'Create tag…',
      disabled: busy && 'Wait for the current action to finish.',
      onSelect: () => actions.input('tag_create', `Create tag at ${short}`, 'v1.0.0', commit.oid),
    },
    {
      label: 'Cherry-pick commit…',
      disabled:
        unavailable ||
        (merge && 'Merge commits cannot be cherry-picked.') ||
        // The dialog can copy the tip to another branch; only the current one has it.
        (tip && !actions.cherryPick && 'This commit is already the tip of the current branch.'),
      onSelect: () =>
        actions.cherryPick
          ? actions.cherryPick([commit])
          : actions.confirm(
              'Cherry-pick commit?',
              `Apply ${label} as a new commit on ${branch}? If it conflicts, resolve the files and continue, or abort.`,
              { action: 'cherry_pick', value: commit.oid },
            ),
    },
    {
      label: 'Revert changes in commit…',
      disabled: unavailable || (merge && 'Merge commits cannot be reverted.'),
      onSelect: () =>
        actions.confirm(
          'Revert commit?',
          `Create a new commit on ${branch} that undoes ${label}? If it conflicts, resolve the files and continue, or abort.`,
          { action: 'revert', value: commit.oid },
        ),
    },
    {
      label: 'Start bisect from here…',
      disabled:
        unavailable ||
        (snapshot.bisect && 'A bisect is already in progress.') ||
        (tip && 'Mark an older commit as good; the current commit is tested as bad.') ||
        (snapshot.files.some((file) => file.index !== '?') &&
          'Commit or stash your changes before bisecting.'),
      onSelect: () =>
        actions.confirm(
          'Start bisect?',
          `Find the commit that introduced a problem: ${label} is marked good and the current commit bad. GitKitten checks out commits in between, one at a time, for you to test and mark good or bad.`,
          { action: 'bisect_start', value: commit.oid },
        ),
    },
    {
      label: 'Check out commit…',
      disabled: unavailable,
      onSelect: () =>
        actions.confirm(
          'Check out commit?',
          `Check out ${label} without a branch (detached HEAD)? New commits made there will not belong to any branch until you create one.`,
          { action: 'checkout_detached', value: commit.oid },
        ),
    },
    {
      label: 'Compare with working files',
      onSelect: () => actions.compare(commit.oid, null, true),
    },
    'separator',
    { label: 'Copy SHA', onSelect: () => actions.copy(commit.oid, 'commit SHA') },
    ...(actions.copyPatch
      ? [
          {
            label: 'Copy as patch',
            disabled: merge && 'Merge commits cannot be exported as a patch.',
            onSelect: () => actions.copyPatch!(commit),
          },
        ]
      : []),
    {
      label: tags.length ? `Copy tag ${tags[0]}` : 'Copy tag',
      disabled: !tags.length && 'This commit has no tags.',
      onSelect: () => actions.copy(tags[0], 'tag name'),
    },
    { label: 'View on GitHub', onSelect: () => actions.viewOnGitHub(commit.oid) },
  ];
}

/**
 * Actions for several commits picked with Ctrl/Shift-click in the graph,
 * which arrive oldest first so they apply in history order.
 */
export function pickedMenu(
  commits: Commit[],
  snapshot: Snapshot,
  busy: boolean,
  actions: MenuActions,
  clear: () => void,
): MenuItem[] {
  const count = `${commits.length} commits`;
  const tips = new Set(snapshot.references.filter((ref) => ref.current).map((ref) => ref.oid));
  return [
    {
      label: `Cherry-pick ${count}…`,
      disabled:
        blocked(snapshot, busy) ||
        (commits.some((commit) => commit.parents.length !== 1) &&
          'Merge and root commits cannot be cherry-picked.') ||
        (!actions.cherryPick &&
          commits.some((commit) => tips.has(commit.oid)) &&
          'The tip of the current branch is already on it.') ||
        (commits.length > 100 && 'Pick at most 100 commits at a time.'),
      onSelect: () =>
        actions.cherryPick
          ? actions.cherryPick(commits)
          : actions.confirm(
              `Cherry-pick ${count}?`,
              `Apply ${count} to ${snapshot.branch} as new commits, oldest first: ${commits
                .map((commit) => commit.oid.slice(0, 7))
                .join(
                  ', ',
                )}. If one conflicts, resolve it and continue, or abort to undo them all.`,
              { action: 'cherry_pick_many', oids: commits.map((commit) => commit.oid) },
            ),
    },
    ...(commits.length === 2
      ? [
          {
            label: 'Compare 2 commits',
            // Oldest first: what changed from the first to the second.
            onSelect: () => actions.compare(commits[0].oid, commits[1].oid, true),
          },
        ]
      : []),
    {
      label: `Copy ${count.replace('commits', 'SHAs')}`,
      onSelect: () => actions.copy(commits.map((commit) => commit.oid).join('\n'), 'commit SHAs'),
    },
    'separator',
    { label: 'Clear selection', onSelect: clear },
  ];
}

/** Right-clicking a commit's author. `login` is their GitHub account, when known. */
export function authorMenu(
  commit: Commit,
  remote: GitHubRemote | null,
  login: string | null,
  actions: { copy: (text: string, what: string) => void; openUrl: (url: string) => void },
): MenuItem[] {
  const repository = remote ? repositoryUrl(remote) : '';
  const unknown = !remote
    ? 'This repository is not on GitHub.'
    : !login && 'No GitHub account was found for this author.';
  return [
    {
      label: 'View profile on GitHub',
      disabled: unknown,
      onSelect: () => actions.openUrl(`${new URL(repository).origin}/${login}`),
    },
    {
      label: 'View their commits on GitHub',
      disabled: unknown,
      onSelect: () => actions.openUrl(`${repository}/commits?author=${encodeURIComponent(login!)}`),
    },
    'separator',
    { label: 'Copy name', onSelect: () => actions.copy(commit.author, 'name') },
    { label: 'Copy email', onSelect: () => actions.copy(commit.email, 'email') },
    ...(login
      ? [{ label: 'Copy GitHub username', onSelect: () => actions.copy(login, 'username') }]
      : []),
  ];
}
