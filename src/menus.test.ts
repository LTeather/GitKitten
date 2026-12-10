import { describe, expect, it, vi } from 'vitest';
import type { MenuItem } from './components/ContextMenu';
import { demoCommits, demoSnapshot } from './demo';
import {
  commitMenu,
  pickedMenu,
  refMenu,
  REWRITE_LIMIT,
  rewriteBlocker,
  type MenuActions,
} from './menus';
import type { Snapshot } from './types';

const actions = (): MenuActions => ({
  mutate: vi.fn(),
  confirm: vi.fn(),
  input: vi.fn(),
  showHistory: vi.fn(),
  copy: vi.fn(),
  viewOnGitHub: vi.fn(),
  undoCommit: vi.fn(),
  amendCommit: vi.fn(),
  rewordCommit: vi.fn(),
  compare: vi.fn(),
  rename: vi.fn(),
  deleteBranch: vi.fn(),
});
const labels = (items: MenuItem[]) =>
  items.map((item) => (item === 'separator' ? '—' : item.label));
const find = (items: MenuItem[], label: string) => {
  const item = items.find((entry) => entry !== 'separator' && entry.label === label);
  if (!item || item === 'separator') throw new Error(`No item ${label}`);
  return item;
};
const ref = (name: string) => demoSnapshot.references.find((item) => item.name === name)!;

describe('branch and tag menus', () => {
  it('offers checkout, merge, rebase and deletion for another local branch', () => {
    const a = actions();
    const items = refMenu(ref('refs/heads/feature/flight-board'), demoSnapshot, false, a);
    expect(labels(items)).toEqual([
      'Check out feature/flight-board',
      'Merge feature/flight-board into main…',
      'Rebase main onto feature/flight-board…',
      '—',
      'Show history',
      'Compare with main',
      'Create branch from feature/flight-board…',
      'Rename…',
      'Copy branch name',
      '—',
      'Delete branch…',
    ]);
    find(items, 'Check out feature/flight-board').onSelect();
    expect(a.mutate).toHaveBeenCalledWith({ action: 'checkout', value: 'feature/flight-board' });
    find(items, 'Delete branch…').onSelect();
    expect(a.deleteBranch).toHaveBeenCalledWith(ref('refs/heads/feature/flight-board'));
    find(items, 'Compare with main').onSelect();
    expect(a.compare).toHaveBeenCalledWith('refs/heads/main', 'refs/heads/feature/flight-board');
    find(items, 'Create branch from feature/flight-board…').onSelect();
    expect(a.input).toHaveBeenCalledWith(
      'branch_create',
      'Create branch from feature/flight-board',
      'feature/my-branch',
      ref('refs/heads/feature/flight-board').oid,
    );
  });

  it('keeps the current branch menu to safe actions', () => {
    expect(labels(refMenu(ref('refs/heads/main'), demoSnapshot, false, actions()))).toEqual([
      'Show history',
      'Create branch from main…',
      'Rename…',
      'Copy branch name',
    ]);
  });

  it('explains why actions are unavailable', () => {
    const busy = refMenu(ref('refs/heads/feature/flight-board'), demoSnapshot, true, actions());
    expect(find(busy, 'Check out feature/flight-board').disabled).toMatch(/Wait/);
    const merging: Snapshot = { ...demoSnapshot, operation: 'merge' };
    const items = refMenu(ref('refs/heads/feature/flight-board'), merging, false, actions());
    expect(find(items, 'Merge feature/flight-board into main…').disabled).toMatch(/merge first/);
    expect(find(items, 'Show history').disabled).toBeFalsy();
    const detached: Snapshot = { ...demoSnapshot, branch: 'Detached HEAD' };
    const rebase = find(
      refMenu(ref('refs/heads/feature/flight-board'), detached, false, actions()),
      'Rebase current branch onto this…',
    );
    expect(rebase.disabled).toMatch(/Check out a branch/);
  });

  it('renames local branches only, starting from the current name', () => {
    const a = actions();
    find(
      refMenu(ref('refs/heads/feature/flight-board'), demoSnapshot, false, a),
      'Rename…',
    ).onSelect();
    expect(a.rename).toHaveBeenCalledWith('feature/flight-board');
    expect(
      labels(refMenu(ref('refs/remotes/origin/main'), demoSnapshot, false, actions())),
    ).not.toContain('Rename…');
  });

  it('gives remote branches and tags their own actions', () => {
    expect(
      labels(refMenu(ref('refs/remotes/origin/main'), demoSnapshot, false, actions())),
    ).toContain('Check out as a local branch');
    const tag = refMenu(ref('refs/tags/v0.8.0'), demoSnapshot, false, actions());
    expect(labels(tag)).toContain('Copy tag name');
    expect(find(tag, 'Delete tag…').danger).toBe(true);
  });

  it('pushes a tag to origin and deletes it there after confirmation', () => {
    const a = actions();
    const tag = refMenu(ref('refs/tags/v0.8.0'), demoSnapshot, false, a);
    find(tag, 'Push tag to origin').onSelect();
    expect(a.mutate).toHaveBeenCalledWith({
      action: 'tag_push',
      value: 'v0.8.0',
      target: 'origin',
    });
    const remove = find(tag, 'Delete tag on origin…');
    expect(remove.danger).toBe(true);
    remove.onSelect();
    expect(a.confirm).toHaveBeenCalledWith(
      'Delete remote tag?',
      expect.stringContaining('Your local tag is kept'),
      { action: 'tag_remote_delete', value: 'v0.8.0', target: 'origin' },
    );
    const offline = refMenu(ref('refs/tags/v0.8.0'), { ...demoSnapshot, remotes: [] }, false, a);
    expect(find(offline, 'Push tag to origin').disabled).toMatch(/Add a remote/);
  });

  it('deletes a remote branch on its remote after confirmation, but never origin/HEAD', () => {
    const a = actions();
    const items = refMenu(ref('refs/remotes/origin/main'), demoSnapshot, false, a);
    const remove = find(items, 'Delete branch on origin…');
    expect(remove.danger).toBe(true);
    remove.onSelect();
    expect(a.mutate).not.toHaveBeenCalled();
    expect(a.confirm).toHaveBeenCalledWith(
      'Delete remote branch?',
      expect.stringContaining('Delete main from origin?'),
      { action: 'remote_branch_delete', value: 'refs/remotes/origin/main' },
    );
    expect(
      find(
        refMenu(ref('refs/remotes/origin/main'), demoSnapshot, true, actions()),
        'Delete branch on origin…',
      ).disabled,
    ).toMatch(/Wait/);

    const symbolic = {
      name: 'refs/remotes/origin/HEAD',
      oid: ref('refs/heads/main').oid,
      current: false,
    };
    expect(labels(refMenu(symbolic, demoSnapshot, false, actions()))).not.toContain(
      'Delete branch on origin…',
    );
  });
});

describe('commit menu', () => {
  const commit = (index: number) => demoCommits[index];

  it('matches the commit actions and passes the commit along', () => {
    const a = actions();
    const items = commitMenu(commit(1), demoSnapshot, false, a);
    expect(labels(items)).toEqual([
      'Undo commit',
      'Amend commit…',
      'Edit message…',
      'Reset to this commit…',
      '—',
      'Create branch from commit…',
      'Create tag…',
      'Cherry-pick commit…',
      'Revert changes in commit…',
      'Start bisect from here…',
      'Check out commit…',
      'Compare with working files',
      '—',
      'Copy SHA',
      'Copy tag',
      'View on GitHub',
    ]);
    find(items, 'Revert changes in commit…').onSelect();
    expect(a.confirm).toHaveBeenCalledWith('Revert commit?', expect.any(String), {
      action: 'revert',
      value: commit(1).oid,
    });
    find(items, 'Create tag…').onSelect();
    expect(a.input).toHaveBeenCalledWith('tag_create', expect.any(String), 'v1.0.0', commit(1).oid);
    find(items, 'Copy SHA').onSelect();
    expect(a.copy).toHaveBeenCalledWith(commit(1).oid, 'commit SHA');
    expect(find(items, 'Copy tag').disabled).toMatch(/no tags/);
  });

  it('undoes only an unpushed, non-merge tip of the current branch', () => {
    const tip = commit(1);
    // Point the current branch at a single-parent commit, with nothing remote on it.
    const atTip = (changes: Partial<Snapshot> = {}): Snapshot => ({
      ...demoSnapshot,
      references: demoSnapshot.references
        .filter((ref) => ref.oid !== tip.oid || !ref.name.startsWith('refs/remotes/'))
        .map((ref) => (ref.current ? { ...ref, oid: tip.oid } : ref)),
      ...changes,
    });
    const a = actions();
    const undo = find(commitMenu(tip, atTip(), false, a), 'Undo commit');
    expect(undo.disabled).toBeFalsy();
    undo.onSelect();
    expect(a.undoCommit).toHaveBeenCalledWith(tip);
    expect(a.mutate).not.toHaveBeenCalled();

    const reason = (snapshot: Snapshot, target = tip, busy = false) =>
      find(commitMenu(target, snapshot, busy, actions()), 'Undo commit').disabled;
    expect(reason(atTip({ ahead: 0 }))).toMatch(/already been pushed/);
    expect(reason(atTip(), commit(2))).toMatch(/Only the latest commit/);
    expect(reason(demoSnapshot, commit(0))).toMatch(/Merge commits/);
    expect(reason(atTip(), tip, true)).toMatch(/Wait/);
  });

  it('amends like undo, and resets only past unpushed commits', () => {
    const a = actions();
    // main is a merge, so it cannot be amended.
    expect(find(commitMenu(commit(0), demoSnapshot, false, a), 'Amend commit…').disabled).toMatch(
      /Merge commits cannot be amended/,
    );
    // Resetting to origin/main's commit removes the merge and the two commits
    // only it brings in; allowed while all of them are unpushed.
    const local = { ...demoSnapshot, unpushed: [0, 1, 3].map((index) => commit(index).oid) };
    const reset = find(
      commitMenu(commit(2), local, false, a, demoCommits),
      'Reset to this commit…',
    );
    expect(reset.disabled).toBeFalsy();
    reset.onSelect();
    expect(a.confirm).toHaveBeenCalledWith(
      expect.stringContaining('Reset main to'),
      expect.stringContaining('none of their changes are lost'),
      { action: 'reset_to', value: commit(2).oid },
    );
    // Resetting to commit 1 would drop the merged-in, already pushed origin/main.
    expect(
      find(commitMenu(commit(1), local, false, a, demoCommits), 'Reset to this commit…').disabled,
    ).toMatch(/already been pushed/);
    expect(
      find(commitMenu(commit(0), local, false, a, demoCommits), 'Reset to this commit…').disabled,
    ).toMatch(/already the latest/);
  });

  it('edits messages of commits in the current branch only, pushed ones too', () => {
    const a = actions();
    const edit = (index: number, snapshot = demoSnapshot) =>
      find(commitMenu(commit(index), snapshot, false, a, demoCommits), 'Edit message…');
    // commit 1 came in through the merge and is unpushed; merges can be edited too.
    expect(edit(1).disabled).toBeFalsy();
    expect(edit(0).disabled).toBeFalsy();
    edit(1).onSelect();
    expect(a.rewordCommit).toHaveBeenCalledWith(commit(1));
    // Pushed commits can be edited; the dialog asks for confirmation.
    expect(edit(2).disabled).toBeFalsy();
    const detached = {
      ...demoSnapshot,
      references: demoSnapshot.references.map((ref) => ({ ...ref, current: false })),
    };
    expect(edit(1, detached).disabled).toMatch(/Check out a branch/);
  });

  it('disables cherry-pick and revert for merges, and cherry-pick for the branch tip', () => {
    const merge = commitMenu(commit(0), demoSnapshot, false, actions());
    expect(find(merge, 'Cherry-pick commit…').disabled).toMatch(/Merge commits/);
    expect(find(merge, 'Revert changes in commit…').disabled).toMatch(/Merge commits/);
    const tagged = demoCommits.find((item) => item.oid === ref('refs/tags/v0.8.0').oid)!;
    expect(labels(commitMenu(tagged, demoSnapshot, false, actions()))).toContain('Copy tag v0.8.0');
  });
});

describe('bisect, patches and picked commits', () => {
  const commit = (index: number) => demoCommits[index];
  it('starts a bisect from an older commit with a clean tree, not during one', () => {
    const a = actions();
    const clean = { ...demoSnapshot, files: [] };
    const start = find(commitMenu(commit(2), clean, false, a), 'Start bisect from here…');
    expect(start.disabled).toBeFalsy();
    start.onSelect();
    expect(a.confirm).toHaveBeenCalledWith('Start bisect?', expect.any(String), {
      action: 'bisect_start',
      value: commit(2).oid,
    });
    const dirty = {
      ...demoSnapshot,
      files: [{ ...demoSnapshot.files[0], index: 'M', worktree: ' ' }],
    };
    expect(
      find(commitMenu(commit(2), dirty, false, a), 'Start bisect from here…').disabled,
    ).toMatch(/stash/);
    const bisecting = {
      ...clean,
      bisect: { bad: null, good: [], skipped: [], remaining: 4, firstBad: null, current: null },
    };
    expect(
      find(commitMenu(commit(2), bisecting, false, a), 'Start bisect from here…').disabled,
    ).toMatch(/already/);
  });

  it('copies a commit as a patch, except merges', () => {
    const a = { ...actions(), copyPatch: vi.fn() };
    find(commitMenu(commit(2), demoSnapshot, false, a), 'Copy as patch').onSelect();
    expect(a.copyPatch).toHaveBeenCalledWith(commit(2));
    const merge = { ...commit(2), parents: ['a'.repeat(40), 'b'.repeat(40)] };
    expect(find(commitMenu(merge, demoSnapshot, false, a), 'Copy as patch').disabled).toMatch(
      /Merge/,
    );
  });

  it('cherry-picks several commits oldest first, refusing merges', () => {
    const a = actions();
    const clear = vi.fn();
    const chosen = [commit(3), commit(2)];
    const items = pickedMenu(chosen, demoSnapshot, false, a, clear);
    expect(labels(items)).toEqual([
      'Cherry-pick 2 commits…',
      'Compare 2 commits',
      'Copy 2 SHAs',
      '—',
      'Clear selection',
    ]);
    find(items, 'Cherry-pick 2 commits…').onSelect();
    expect(a.confirm).toHaveBeenCalledWith('Cherry-pick 2 commits?', expect.any(String), {
      action: 'cherry_pick_many',
      oids: [commit(3).oid, commit(2).oid],
    });
    find(items, 'Clear selection').onSelect();
    expect(clear).toHaveBeenCalled();
    const merge = { ...commit(2), parents: ['a'.repeat(40), 'b'.repeat(40)] };
    expect(
      find(pickedMenu([merge, commit(3)], demoSnapshot, false, a, clear), 'Cherry-pick 2 commits…')
        .disabled,
    ).toMatch(/Merge/);
  });
});

describe('adding changes to an earlier commit', () => {
  const label = 'Add selected changes to this commit…';
  const [tip, older] = demoCommits;
  const item = (files: number, snapshot: Snapshot, commit = older) => {
    const start = vi.fn();
    const items = commitMenu(
      commit,
      snapshot,
      false,
      { ...actions(), addChanges: { files, start } },
      demoCommits,
    );
    return { ...find(items, label), start };
  };
  const snapshot = (unpushed: string[]): Snapshot => ({
    ...demoSnapshot,
    remotes: ['origin'],
    operation: null,
    files: [],
    unpushed,
  });

  it('offers it for unpushed commits once changes are ticked', () => {
    const open = snapshot([tip.oid, older.oid]);
    expect(item(0, open).disabled).toMatch(/Tick the changes/);
    expect(item(2, snapshot([tip.oid])).disabled).toMatch(/already been pushed/);
    const ready = item(2, open);
    expect(ready.disabled).toBeFalsy();
    ready.onSelect();
    expect(ready.start).toHaveBeenCalledWith(older);
    expect(item(2, { ...snapshot([]), remotes: [] }).disabled).toBeFalsy();
  });

  it('pins and unpins branches, not tags', () => {
    const branch = ref('refs/heads/feature/flight-board');
    const toggle = vi.fn();
    const move = vi.fn();
    const menu = (names: string[], item = branch) =>
      refMenu(item, demoSnapshot, false, { ...actions(), pins: { names, toggle, move } });
    find(menu([]), 'Pin branch').onSelect();
    expect(toggle).toHaveBeenCalledWith(branch.name);
    expect(labels(menu([branch.name]))).toContain('Unpin branch');
    // Deleted branches and remote ones are passed over.
    const pinned = menu(['refs/heads/main', 'refs/heads/gone', 'refs/remotes/x/y', branch.name]);
    find(pinned, 'Move pin up').onSelect();
    expect(move).toHaveBeenCalledWith(branch.name, 'refs/heads/main');
    expect(labels(pinned)).not.toContain('Move pin down');
    const tag = demoSnapshot.references.find((item) => item.name.startsWith('refs/tags/'))!;
    expect(labels(menu([], tag))).not.toContain('Pin branch');
  });
});

describe('rewriting commits', () => {
  it('refuses more commits than Git can be handed at once', () => {
    const base = demoCommits[0];
    const history = Array.from({ length: REWRITE_LIMIT + 2 }, (_, n) => ({
      ...base,
      oid: n.toString(16).padStart(40, '0'),
      parents: n ? [(n - 1).toString(16).padStart(40, '0')] : [],
    })).reverse();
    const snapshot: Snapshot = {
      ...demoSnapshot,
      files: [],
      references: [{ ...demoSnapshot.references[0], current: true, oid: history[0].oid }],
    };
    // From the tip back, the limit itself is allowed and one more is not.
    expect(rewriteBlocker(history[REWRITE_LIMIT - 1], snapshot, history)).toBe(false);
    expect(rewriteBlocker(history[REWRITE_LIMIT], snapshot, history)).toMatch(/at most 500/);
  });
});
