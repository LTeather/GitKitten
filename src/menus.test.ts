import { describe, expect, it, vi } from 'vitest';
import type { MenuItem } from './components/ContextMenu';
import { demoCommits, demoSnapshot } from './demo';
import { commitMenu, refMenu, type MenuActions } from './menus';
import type { Snapshot } from './types';

const actions = (): MenuActions => ({
  mutate: vi.fn(),
  confirm: vi.fn(),
  input: vi.fn(),
  showHistory: vi.fn(),
  copy: vi.fn(),
  viewOnGitHub: vi.fn(),
  undoCommit: vi.fn(),
  rename: vi.fn(),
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
      'Create branch from feature/flight-board…',
      'Rename…',
      'Copy branch name',
      '—',
      'Delete branch…',
      'Force-delete branch…',
    ]);
    find(items, 'Check out feature/flight-board').onSelect();
    expect(a.mutate).toHaveBeenCalledWith({ action: 'checkout', value: 'feature/flight-board' });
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
      '—',
      'Create branch from commit…',
      'Create tag…',
      'Cherry-pick commit…',
      'Revert changes in commit…',
      'Check out commit…',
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

  it('disables cherry-pick and revert for merges, and cherry-pick for the branch tip', () => {
    const merge = commitMenu(commit(0), demoSnapshot, false, actions());
    expect(find(merge, 'Cherry-pick commit…').disabled).toMatch(/Merge commits/);
    expect(find(merge, 'Revert changes in commit…').disabled).toMatch(/Merge commits/);
    const tagged = demoCommits.find((item) => item.oid === ref('refs/tags/v0.8.0').oid)!;
    expect(labels(commitMenu(tagged, demoSnapshot, false, actions()))).toContain('Copy tag v0.8.0');
  });
});
