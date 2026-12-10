import { describe, expect, it } from 'vitest';
import { splitHunks } from '../diff';
import { ObjectStore, SandboxRepo, type Tree } from './repo';

const me = { name: 'Demo Kitten', email: 'demo@gitkitten.test' };
it('previews committed merges without changing staging, files or operation state', () => {
  const r = repo();
  const base = r.headOid()!;
  const other = r.store.create(
    { ...r.store.get(base).tree, 'cat.txt': 'incoming\n' },
    'incoming',
    [base],
    me,
  );
  const head = r.store.create(
    { ...r.store.get(base).tree, 'cat.txt': 'current\n' },
    'current',
    [base],
    me,
  );
  r.refs.set('refs/heads/main', head);
  r.refs.set('refs/heads/feature', other);
  r.index['cat.txt'] = 'staged';
  r.worktree['cat.txt'] = 'local';
  const before = JSON.stringify([r.index, r.worktree, [...r.refs], r.operation]);
  expect(r.mergePreflight('refs/heads/feature')).toEqual({
    head,
    target: other,
    clean: false,
    files: ['cat.txt'],
    count: 1,
  });
  expect(JSON.stringify([r.index, r.worktree, [...r.refs], r.operation])).toBe(before);
});
it('follows file renames on the selected sandbox branch', () => {
  const r = repo({ 'old.ts': 'const cat = 1;\n' });
  const first = r.headOid()!;
  const renamed = r.store.create({ 'new.ts': 'const cat = 1;\n' }, 'rename', [first], me);
  r.refs.set('refs/heads/main', renamed);
  expect(r.history(10, null, 'new.ts').map((c) => c.subject)).toEqual(['rename', 'base']);
  expect(r.history(10, null, 'new*.ts')).toEqual([]);
});

it('manages LFS patterns and stages submodule additions and removals', () => {
  const r = repo();
  const remote = {
    url: 'https://example.com/library.git',
    refs: new Map([['main', r.headOid()!]]),
    defaultBranch: 'main',
  };
  r.resolveRemote = () => remote;
  r.mutate({ action: 'submodule_add', value: remote.url, target: 'vendor/library' });
  expect(r.linked().submodules[0].path).toBe('vendor/library');
  expect(r.index['.gitmodules']).toContain(remote.url);
  expect(() =>
    r.mutate({ action: 'submodule_add', value: remote.url, target: '../escape' }),
  ).toThrow();
  r.mutate({ action: 'submodule_remove', value: 'vendor/library' });
  expect(r.linked().submodules).toEqual([]);
  expect(r.index['vendor/library']).toBeUndefined();
  r.mutate({ action: 'lfs_track', value: '*.psd' });
  expect(r.linked().lfs.tracking).toContain('*.psd');
  expect(r.worktree['.gitattributes']).toContain('filter=lfs');
  r.mutate({ action: 'lfs_untrack', value: '*.psd' });
  expect(r.linked().lfs.used).toBe(false);
});
const file = (n: number, edits: Record<number, string> = {}) =>
  Array.from({ length: n }, (_, i) => `${edits[i + 1] ?? `line ${i + 1}`}\n`).join('');

function repo(tree: Tree = { 'cat.txt': file(30), 'dog.txt': 'woof\n' }) {
  const store = new ObjectStore();
  const r = new SandboxRepo('/sandbox/test', store, me);
  const base = store.create(tree, 'base', [], me);
  r.refs.set('refs/heads/main', base);
  r.index = { ...tree };
  r.worktree = { ...tree };
  return r;
}
const run = (r: SandboxRepo, action: string, value?: string, paths?: string[]) =>
  r.mutate({ action, value, paths });
const error = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { message: string }).message;
  }
  throw new Error('expected an error');
};
const commit = (r: SandboxRepo, path: string, text: string, message = text) => {
  r.worktree[path] = text;
  run(r, 'commit_selected', message, [path]);
};

describe('sandbox repository', () => {
  it('reports porcelain-style status and commits selected files', () => {
    const r = repo();
    r.worktree['cat.txt'] = file(30, { 1: 'changed' });
    r.worktree['new.txt'] = 'hello\n';
    run(r, 'stage', undefined, ['cat.txt']);
    r.worktree['cat.txt'] = file(30, { 1: 'changed', 5: 'again' });
    expect(r.status().map((f) => [f.path, f.index + f.worktree])).toEqual([
      ['cat.txt', 'MM'],
      ['new.txt', '??'],
    ]);
    run(r, 'commit_selected', 'Add new', ['new.txt']);
    expect(r.history(5)[0].subject).toBe('Add new');
    expect(r.status().map((f) => f.path)).toEqual(['cat.txt']);
    expect(r.index['cat.txt']).toBe(file(30, { 1: 'changed' }));
  });

  it('commits chosen hunks and leaves the rest pending', () => {
    const r = repo();
    r.worktree['cat.txt'] = file(30, { 2: 'top', 28: 'bottom' });
    const [, bottom] = splitHunks(r.diff('cat.txt', 'working').text).hunks;
    r.mutate({
      action: 'commit_selected',
      value: 'Top',
      paths: ['cat.txt'],
      hunks: [{ path: 'cat.txt', exclude: [bottom] }],
    });
    expect(r.headTree()['cat.txt']).toBe(file(30, { 2: 'top' }));
    expect(splitHunks(r.diff('cat.txt', 'working').text).hunks).toEqual([bottom]);
    expect(
      error(() =>
        r.mutate({
          action: 'commit_selected',
          value: 'x',
          paths: ['cat.txt'],
          hunks: [{ path: 'cat.txt', exclude: ['@@ -1 +1 @@'] }],
        }),
      ),
    ).toMatch(/changed since/);
  });

  it('switches branches, carrying unrelated edits and refusing overwrites', () => {
    const r = repo();
    run(r, 'branch_create', 'feature');
    commit(r, 'cat.txt', file(30, { 3: 'feature' }));
    run(r, 'checkout', 'main');
    expect(r.worktree['cat.txt']).toBe(file(30));
    r.worktree['dog.txt'] = 'bark\n';
    run(r, 'checkout', 'feature');
    expect(r.worktree['dog.txt']).toBe('bark\n');
    r.worktree['cat.txt'] = 'mine\n';
    expect(error(() => run(r, 'checkout', 'main'))).toMatch(/would be overwritten/);
  });

  it('merges cleanly, then stops on a conflict that the editor resolves', () => {
    const r = repo();
    run(r, 'branch_create', 'feature');
    commit(r, 'cat.txt', file(30, { 3: 'feature' }));
    run(r, 'checkout', 'main');
    commit(r, 'cat.txt', file(30, { 27: 'main' }));
    run(r, 'merge', 'refs/heads/feature');
    expect(r.headTree()['cat.txt']).toBe(file(30, { 3: 'feature', 27: 'main' }));
    expect(r.history(1)[0].parents).toHaveLength(2);

    run(r, 'checkout', 'feature');
    commit(r, 'dog.txt', 'feature dog\n');
    run(r, 'checkout', 'main');
    commit(r, 'dog.txt', 'main dog\n');
    expect(error(() => run(r, 'merge', 'refs/heads/feature'))).toMatch(
      /CONFLICT \(content\): Merge conflict in dog.txt/,
    );
    expect(r.snapshot().operation).toBe('merge');
    expect(r.status().find((f) => f.path === 'dog.txt')).toMatchObject({
      index: 'U',
      worktree: 'U',
    });
    const text = r.conflictFile('dog.txt').text!;
    expect(text).toBe('<<<<<<< HEAD\nmain dog\n=======\nfeature dog\n>>>>>>> feature\n');
    expect(error(() => run(r, 'operation_continue'))).toMatch(/unmerged/);
    expect(() =>
      r.mutate({ action: 'conflict_resolve', value: 'x', paths: ['dog.txt'], expected: 'stale' }),
    ).toThrow();
    r.mutate({
      action: 'conflict_resolve',
      value: 'both dogs\n',
      paths: ['dog.txt'],
      expected: text,
    });
    run(r, 'operation_continue');
    expect(r.snapshot().operation).toBeNull();
    expect(r.headTree()['dog.txt']).toBe('both dogs\n');
  });

  it('cherry-picks, and can skip or abort a conflicting pick', () => {
    const r = repo();
    run(r, 'branch_create', 'feature');
    commit(r, 'cat.txt', file(30, { 3: 'feature' }), 'Feature cat');
    const pick = r.headOid()!;
    commit(r, 'dog.txt', 'feature dog\n', 'Feature dog');
    const conflicting = r.headOid()!;
    run(r, 'checkout', 'main');
    run(r, 'cherry_pick', pick);
    expect(r.history(1)[0].subject).toBe('Feature cat');
    commit(r, 'dog.txt', 'main dog\n');
    const tip = r.headOid();
    expect(error(() => run(r, 'cherry_pick', conflicting))).toMatch(/could not apply/);
    expect(r.snapshot().operation).toBe('cherry-pick');
    run(r, 'operation_abort');
    expect([r.headOid(), r.snapshot().operation, r.worktree['dog.txt']]).toEqual([
      tip,
      null,
      'main dog\n',
    ]);
    expect(() => run(r, 'cherry_pick', conflicting)).toThrow();
    r.mutate({ action: 'conflict_take', value: 'theirs', paths: ['dog.txt'] });
    run(r, 'operation_continue');
    expect(r.history(1)[0].subject).toBe('Feature dog');
  });

  it('cherry-picks onto another branch, switching to it first', () => {
    const r = repo();
    run(r, 'branch_create', 'feature');
    commit(r, 'dog.txt', 'feature dog\n', 'Feature dog');
    const pick = r.headOid()!;
    run(r, 'checkout', 'main');
    run(r, 'branch_create', 'release');
    run(r, 'checkout', 'main');
    const main = r.headOid();
    expect(
      error(() => r.mutate({ action: 'cherry_pick', value: pick, target: 'missing' })),
    ).toMatch(/existing local branch/);
    r.mutate({ action: 'cherry_pick', value: pick, target: 'release' });
    expect(r.snapshot().branch).toBe('release');
    expect(r.history(1, 'release')[0].subject).toBe('Feature dog');
    expect(r.refs.get('refs/heads/main')).toBe(main);
    r.mutate({ action: 'undo', value: r.snapshot().undo!.id });
    expect(r.refs.get('refs/heads/release')).toBe(main);

    // With a base, a new branch is created there for the pick.
    expect(
      error(() => r.mutate({ action: 'cherry_pick', value: pick, target: 'main', base: main! })),
    ).toMatch(/already exists/);
    r.mutate({ action: 'cherry_pick', value: pick, target: 'hotfix', base: main! });
    expect(r.snapshot().branch).toBe('hotfix');
    expect(r.history(2, 'hotfix').map((c) => c.subject)).toEqual(['Feature dog', 'base']);
    r.mutate({ action: 'undo', value: r.snapshot().undo!.id });
    expect(r.refs.get('refs/heads/hotfix')).toBe(main);
  });

  it('rebases a branch, stopping on conflicts and continuing or aborting', () => {
    const r = repo();
    run(r, 'branch_create', 'feature');
    commit(r, 'cat.txt', file(30, { 3: 'feature' }), 'Feature cat');
    commit(r, 'dog.txt', 'feature dog\n', 'Feature dog');
    run(r, 'checkout', 'main');
    commit(r, 'cat.txt', file(30, { 27: 'main' }), 'Main cat');
    run(r, 'checkout', 'feature');
    const orig = r.headOid();
    run(r, 'rebase', 'refs/heads/main');
    expect(r.history(3, 'feature').map((c) => c.subject)).toEqual([
      'Feature dog',
      'Feature cat',
      'Main cat',
    ]);
    expect(r.snapshot().branch).toBe('feature');
    expect(run(r, 'rebase', 'main')).toMatch(/up to date/);

    run(r, 'checkout', 'main');
    commit(r, 'dog.txt', 'main dog\n', 'Main dog');
    run(r, 'checkout', 'feature');
    const before = r.headOid();
    expect(error(() => run(r, 'rebase', 'main'))).toMatch(/could not apply .*Feature dog/);
    expect(r.snapshot()).toMatchObject({ operation: 'rebase', branch: 'Detached HEAD' });
    run(r, 'operation_abort');
    expect([r.headOid(), r.snapshot().branch]).toEqual([before, 'feature']);
    expect(orig).not.toBe(before);

    expect(() => run(r, 'rebase', 'main')).toThrow();
    r.mutate({ action: 'conflict_take', value: 'theirs', paths: ['dog.txt'] });
    run(r, 'operation_continue');
    expect(r.snapshot().operation).toBeNull();
    expect(r.history(3, 'feature').map((c) => c.subject)).toEqual([
      'Feature dog',
      'Feature cat',
      'Main dog',
    ]);
  });

  it('stashes and restores work, including untracked files', () => {
    const r = repo();
    r.worktree['cat.txt'] = 'edited\n';
    r.worktree['new.txt'] = 'new\n';
    run(r, 'stash_save', 'wip');
    expect(r.status()).toEqual([]);
    expect(r.snapshot().stashes).toEqual([{ name: 'stash@{0}', message: 'On main: wip' }]);
    run(r, 'stash_pop', 'stash@{0}');
    expect([r.worktree['cat.txt'], r.worktree['new.txt'], r.stashes.length]).toEqual([
      'edited\n',
      'new\n',
      0,
    ]);
  });

  it('pushes, fetches and pulls through a simulated remote', () => {
    const r = repo();
    r.remote = { url: 'https://github.com/kitten/cat.git', refs: new Map() };
    expect(r.snapshot().upstream).toBeNull();
    run(r, 'push', 'origin');
    expect(r.snapshot()).toMatchObject({ upstream: 'origin/main', ahead: 0, behind: 0 });
    commit(r, 'dog.txt', 'local\n');
    expect(r.snapshot().ahead).toBe(1);
    const theirs = r.store.create(
      { ...r.store.get(r.remote.refs.get('main')!).tree, 'x.txt': 'x\n' },
      'Teammate',
      [r.remote.refs.get('main')!],
      me,
    );
    r.remote.refs.set('main', theirs);
    expect(error(() => run(r, 'push'))).toMatch(/rejected/);
    run(r, 'fetch');
    expect(r.snapshot()).toMatchObject({ ahead: 1, behind: 1 });
    expect(error(() => run(r, 'pull_ff_only'))).toMatch(/Not possible to fast-forward/);
    run(r, 'pull');
    expect(r.history(1)[0].parents).toHaveLength(2);
    run(r, 'push');
    expect(r.snapshot()).toMatchObject({ ahead: 0, behind: 0 });
    expect(r.worktree['x.txt']).toBe('x\n');
  });

  it('pulls with unrelated uncommitted changes and keeps them, like Git', () => {
    const r = repo();
    r.remote = { url: 'https://github.com/kitten/cat.git', refs: new Map() };
    run(r, 'push', 'origin');
    const teammate = (tree: Tree, parent: string) => {
      const oid = r.store.create(tree, 'Teammate', [parent], me);
      r.remote!.refs.set('main', oid);
      return oid;
    };
    const tip = r.remote.refs.get('main')!;
    teammate({ ...r.store.get(tip).tree, 'x.txt': 'x\n' }, tip);
    r.worktree['cat.txt'] = file(30, { 3: 'mine' });
    r.worktree['notes.txt'] = 'untracked\n';
    run(r, 'pull');
    expect(r.worktree['x.txt']).toBe('x\n');
    expect(r.worktree['cat.txt']).toBe(file(30, { 3: 'mine' }));
    expect(r.status().map((f) => f.path)).toEqual(['cat.txt', 'notes.txt']);

    // A diverged pull merges, still keeping the unrelated edit.
    commit(r, 'dog.txt', 'local\n');
    const remoteTip = r.remote.refs.get('main')!;
    teammate({ ...r.store.get(remoteTip).tree, 'y.txt': 'y\n' }, remoteTip);
    run(r, 'pull');
    expect(r.history(1)[0].parents).toHaveLength(2);
    expect(r.worktree['cat.txt']).toBe(file(30, { 3: 'mine' }));

    // A local change to a file the pull changes is refused, naming the file.
    const next = r.remote.refs.get('main')!;
    teammate({ ...r.store.get(next).tree, 'cat.txt': 'theirs\n' }, next);
    expect(error(() => run(r, 'pull'))).toMatch(/overwritten by merge:\n\tcat.txt/);
    expect(r.worktree['cat.txt']).toBe(file(30, { 3: 'mine' }));
  });
});

describe('sandbox commit actions', () => {
  it('starts branches and tags at a chosen commit and checks out commits', () => {
    const r = repo();
    const base = r.headOid()!;
    commit(r, 'dog.txt', 'later\n');
    r.mutate({ action: 'branch_create', value: 'from-base', base });
    expect([r.branch(), r.headOid(), r.worktree['dog.txt']]).toEqual(['from-base', base, 'woof\n']);
    r.mutate({ action: 'tag_create', value: 'v1', base });
    expect(r.refs.get('refs/tags/v1')).toBe(base);
    expect(() => r.mutate({ action: 'tag_create', value: 'v2', base: 'main' })).toThrow();
    run(r, 'checkout', 'main');
    run(r, 'checkout_detached', base);
    expect(r.snapshot().branch).toBe('Detached HEAD');
  });

  it('reverts a commit, or stops on a conflict that can be aborted', () => {
    const r = repo();
    commit(r, 'dog.txt', 'bark\n', 'Bark');
    const bark = r.headOid()!;
    run(r, 'revert', bark);
    expect(r.history(1)[0].subject).toBe('Revert "Bark"');
    expect(r.worktree['dog.txt']).toBe('woof\n');

    commit(r, 'dog.txt', 'growl\n', 'Growl');
    commit(r, 'dog.txt', 'howl\n', 'Howl');
    const growl = r.history(2)[1].oid;
    expect(() => run(r, 'revert', growl)).toThrow(/could not revert/);
    expect(r.snapshot().operation).toBe('revert');
    run(r, 'operation_abort');
    expect([r.snapshot().operation, r.worktree['dog.txt']]).toEqual([null, 'howl\n']);
  });

  it('deletes a branch on the remote, keeping local branches', () => {
    const r = repo();
    r.remote = { url: 'https://github.com/kitten/cat.git', refs: new Map() };
    run(r, 'branch_create', 'topic');
    run(r, 'push', 'origin');
    expect(r.refs.has('refs/remotes/origin/topic')).toBe(true);
    expect(error(() => run(r, 'remote_branch_delete', 'refs/remotes/origin/HEAD'))).toMatch(
      /existing remote branch/,
    );
    run(r, 'remote_branch_delete', 'refs/remotes/origin/topic');
    expect(r.remote.refs.has('topic')).toBe(false);
    expect(r.refs.has('refs/remotes/origin/topic')).toBe(false);
    expect(r.refs.has('refs/heads/topic')).toBe(true);
  });
});

for (const changes of ['stash', 'move'] as const) {
  it(`switches branches while preserving ${changes} changes`, () => {
    const r = repo();
    run(r, 'branch_create', 'feature');
    run(r, 'checkout', 'main');
    r.worktree['cat.txt'] = 'staged\n';
    run(r, 'stage', undefined, ['cat.txt']);
    r.worktree['cat.txt'] = 'working\n';
    r.worktree['new.txt'] = 'untracked\n';
    r.mutate({ action: 'checkout', value: 'feature', changes });
    expect(r.snapshot().branch).toBe('feature');
    if (changes === 'stash') {
      expect(r.status()).toEqual([]);
      expect(r.stashes[0].message).toContain('main');
      expect(r.stashes[0].worktree['new.txt']).toBe('untracked\n');
    } else {
      expect(r.worktree['cat.txt']).toBe('working\n');
      expect(r.index['cat.txt']).toBe('staged\n');
      expect(r.worktree['new.txt']).toBe('untracked\n');
      expect(r.stashes).toHaveLength(0);
    }
  });
}

it('file actions ignore literal untracked files and discard both staged and unstaged edits', () => {
  const r = repo();
  r.worktree['new [cat].txt'] = 'new\n';
  r.mutate({ action: 'ignore_file', paths: ['new [cat].txt'] });
  expect(r.worktree['.gitignore']).toBe('/new\\ \\[cat\\].txt\n');
  expect(r.status().some((file) => file.path === 'new [cat].txt')).toBe(false);
  r.worktree['cat.txt'] = 'staged\n';
  run(r, 'stage', undefined, ['cat.txt']);
  r.worktree['cat.txt'] = 'unstaged\n';
  r.mutate({ action: 'discard_file', paths: ['cat.txt'] });
  expect(r.status().some((file) => file.path === 'cat.txt')).toBe(false);
  r.worktree['delete.txt'] = 'new\n';
  r.mutate({ action: 'discard_file', paths: ['delete.txt'] });
  expect(r.worktree['delete.txt']).toBeUndefined();
});

it('previews saved files against their stash base and guards actions after the list moves', () => {
  const r = repo();
  r.worktree['cat.txt'] = 'saved\n';
  r.worktree['new.txt'] = 'new\n';
  delete r.worktree['dog.txt'];
  run(r, 'stash_save', 'First');
  const preview = r.stashDetails('stash@{0}');
  expect(preview.files.map((file) => [file.path, file.index])).toEqual([
    ['cat.txt', 'M'],
    ['dog.txt', 'D'],
    ['new.txt', 'A'],
  ]);
  expect(r.diff('new.txt', 'stash', preview.oid).text).toContain('+new');
  expect(r.status()).toEqual([]);
  r.worktree['cat.txt'] = 'second\n';
  run(r, 'stash_save', 'Second');
  expect(
    error(() => r.mutate({ action: 'stash_pop', value: 'stash@{0}', expected: preview.oid })),
  ).toContain('stash list changed');
  expect(r.stashes).toHaveLength(2);
  r.mutate({ action: 'stash_pop', value: 'stash@{1}', expected: preview.oid });
  expect(r.stashes).toHaveLength(1);
  expect(r.worktree['cat.txt']).toBe('saved\n');
});

it('undoes an unpushed commit, keeping its changes staged', () => {
  const r = repo();
  const base = r.headOid()!;
  expect(error(() => run(r, 'commit_undo', base))).toMatch(/first commit/);
  commit(r, 'dog.txt', 'howl\n');
  const tip = r.headOid()!;
  expect(error(() => run(r, 'commit_undo', base))).toMatch(/no longer the latest/);
  run(r, 'commit_undo', tip);
  expect(r.headOid()).toBe(base);
  expect(r.snapshot().files).toEqual([
    expect.objectContaining({ path: 'dog.txt', index: 'M', worktree: ' ' }),
  ]);

  r.remote = { url: 'https://github.com/kitten/cat.git', refs: new Map() };
  commit(r, 'dog.txt', 'yip\n');
  run(r, 'push', 'origin');
  expect(error(() => run(r, 'commit_undo', r.headOid()!))).toMatch(/already been pushed/);
});

it('rewords an older unpushed commit and keeps later ones', () => {
  const r = repo();
  commit(r, 'dog.txt', 'howl\n', 'two');
  const two = r.headOid()!;
  commit(r, 'cat.txt', 'meow\n', 'three');
  r.worktree['dog.txt'] = 'edited\n';
  r.mutate({ action: 'commit_reword', value: two, target: 'two, reworded' });
  const log = r.history(10).map((item) => item.subject);
  expect(log).toEqual(['three', 'two, reworded', 'base']);
  expect(r.headTree()['cat.txt']).toBe('meow\n');
  expect(r.worktree['dog.txt']).toBe('edited\n');
  expect(error(() => r.mutate({ action: 'commit_reword', value: two, target: 'x' }))).toMatch(
    /current branch's history/,
  );

  r.remote = { url: 'https://github.com/kitten/cat.git', refs: new Map() };
  run(r, 'push', 'origin');
  const tip = r.headOid()!;
  expect(error(() => r.mutate({ action: 'commit_reword', value: tip, target: 'x' }))).toMatch(
    /already been pushed/,
  );
});

describe('sandbox history, tags and worktrees', () => {
  it('searches all history by message, author and abbreviated ID', () => {
    const r = repo();
    commit(r, 'dog.txt', 'bark\n', 'Teach the dog to bark');
    commit(r, 'dog.txt', 'sit\n', 'Sit');
    const bark = r.history(5).find((c) => c.subject.startsWith('Teach'))!;
    expect(r.search('DOG TO').map((c) => c.subject)).toEqual(['Teach the dog to bark']);
    expect(r.search(bark.oid.slice(0, 6)).map((c) => c.oid)).toEqual([bark.oid]);
    expect(r.search('Demo Kitten')).toHaveLength(3);
    expect(r.search('   ')).toEqual([]);
  });

  it('finds tags on HEAD that origin lacks', () => {
    const r = repo();
    r.remote = { url: 'https://github.com/kitten/cat.git', refs: new Map() };
    run(r, 'tag_create', 'v1');
    expect(r.unpushedTags()).toEqual(['v1']);
    r.mutate({ action: 'tag_push', value: 'v1', target: 'origin' });
    expect(r.unpushedTags()).toEqual([]);
  });

  it('opens a linked worktree that shares branches with the main one', () => {
    const r = repo();
    r.mutate({ action: 'worktree_add', value: '/sandbox/feature', target: 'feature' });
    const linked = r.openWorktree('/sandbox/feature');
    expect(linked.branch()).toBe('feature');
    expect(linked.linked().worktrees.map((w) => [w.path, w.current])).toEqual([
      ['/sandbox/test', false],
      ['/sandbox/feature', true],
    ]);
    commit(linked, 'dog.txt', 'feature\n', 'Feature work');
    expect(r.history(5, 'feature')[0].subject).toBe('Feature work');
    expect(r.worktree['dog.txt']).toBe('woof\n');
    expect(error(() => r.openWorktree('/sandbox/elsewhere'))).toMatch(/not a git repository/);
    expect(error(() => run(r, 'submodule_update', 'lib'))).toMatch(/submodule/);
  });
});

describe('sandbox undo, bisect, patches and picks', () => {
  it('undoes the last operation once, keeping local changes', () => {
    const r = repo();
    run(r, 'branch_create', 'feature');
    commit(r, 'dog.txt', 'bark\n', 'Bark');
    commit(r, 'dog.txt', 'sit\n', 'Sit');
    const [sit, bark] = r.history(2).map((c) => c.oid);
    run(r, 'checkout', 'main');
    const before = r.headOid();
    r.mutate({ action: 'cherry_pick_many', oids: [bark, sit] });
    expect(r.history(3, 'main').map((c) => c.subject)).toEqual(['Sit', 'Bark', 'base']);
    const undo = r.snapshot().undo!;
    expect(undo.label).toBe('cherry-pick');
    r.worktree['notes.txt'] = 'keep\n';
    expect(error(() => r.mutate({ action: 'undo', value: 'nope' }))).toMatch(/nothing to undo/);
    r.mutate({ action: 'undo', value: undo.id });
    expect(r.headOid()).toBe(before);
    expect(r.worktree['notes.txt']).toBe('keep\n');
    expect(r.snapshot().undo).toBeNull();

    r.mutate({ action: 'branch_delete', value: 'feature', force: true });
    expect(r.snapshot().undo!.label).toBe('deletion of branch feature');
    r.mutate({ action: 'undo', value: r.snapshot().undo!.id });
    expect(r.refs.get('refs/heads/feature')).toBe(sit);
  });

  it('bisects to the first bad commit and returns to the branch', () => {
    const r = repo({ 'n.txt': '0\n' });
    const oids = [r.headOid()!];
    for (let n = 1; n < 8; n++) {
      commit(r, 'n.txt', `${n}\n`, `c${n}`);
      oids.push(r.headOid()!);
    }
    r.mutate({ action: 'bisect_start', value: oids[0] });
    for (let step = 0; step < 8 && !r.snapshot().bisect!.firstBad; step++) {
      const n = Number(r.worktree['n.txt']);
      r.mutate({ action: n >= 5 ? 'bisect_bad' : 'bisect_good' });
    }
    expect(r.snapshot().bisect!.firstBad).toBe(oids[5]);
    r.mutate({ action: 'bisect_reset' });
    expect(r.snapshot()).toMatchObject({ branch: 'main', bisect: null });
    expect(r.worktree['n.txt']).toBe('7\n');
  });

  it('exports a commit as a patch that applies to the working files, all or nothing', () => {
    const r = repo();
    commit(r, 'cat.txt', file(30, { 3: 'three', 28: 'twenty-eight' }), 'Edit cat');
    commit(r, 'new.txt', 'hello', 'Add new');
    const [added, edited] = r.history(2).map((c) => c.oid);
    const patchText = r.formatPatch(edited) + r.formatPatch(added);
    expect(patchText).toContain('Subject: [PATCH] Edit cat');
    r.mutate({ action: 'reset_to', value: r.history(3)[2].oid });
    run(r, 'discard_file', undefined, ['cat.txt', 'new.txt']);
    r.mutate({ action: 'patch_apply', value: patchText });
    expect(r.worktree['cat.txt']).toBe(file(30, { 3: 'three', 28: 'twenty-eight' }));
    expect(r.worktree['new.txt']).toBe('hello');
    // Applying twice fails without changing anything.
    expect(error(() => r.mutate({ action: 'patch_apply', value: patchText }))).toMatch(
      /does not apply/,
    );
    expect(error(() => r.mutate({ action: 'patch_apply', value: 'hello' }))).toMatch(/diff --git/);
  });

  it('searches changes like git log -S and keeps annotated tag messages', () => {
    const r = repo();
    commit(r, 'dog.txt', 'woof\nfetch the ball\n', 'Teach a trick');
    commit(r, 'dog.txt', 'woof\n', 'Forget it');
    expect(r.search('FETCH THE', true).map((c) => c.subject)).toEqual([
      'Forget it',
      'Teach a trick',
    ]);
    expect(r.search('trick', true)).toEqual([]);
    r.mutate({ action: 'tag_create', value: 'v1', target: 'First release' });
    expect(r.tagMessages.get('v1')).toBe('First release');
  });
});

describe('cleaning up, adding to commits and pulling over changes', () => {
  const published = (tree?: Tree) => {
    const r = repo(tree);
    r.remote = {
      url: 'https://github.com/kitten/cat.git',
      refs: new Map(),
      defaultBranch: 'main',
    };
    run(r, 'push', 'origin');
    return r;
  };

  it('lists merged and gone branches, deletes several and brings them back', () => {
    const r = published();
    const base = r.headOid()!;
    r.refs.set('refs/heads/merged', base);
    const squashed = r.store.create({ 'x.txt': 'x\n' }, 'x', [base], me);
    r.refs.set('refs/heads/squashed', squashed);
    r.upstreams.set('squashed', 'origin/squashed');
    r.refs.set('refs/heads/active', r.store.create({ 'y.txt': 'y\n' }, 'y', [base], me));
    const found = r.staleBranches();
    expect(found.base).toBe('main');
    expect(found.branches.map((b) => [b.name, b.merged, b.gone, b.unmerged])).toEqual([
      ['merged', true, false, 0],
      ['squashed', false, true, 1],
    ]);
    const remove = (branches: { name: string; oid: string }[]) =>
      r.mutate({ action: 'branches_delete', branches });
    expect(error(() => remove([{ name: 'merged', oid: squashed }]))).toMatch(/Nothing was deleted/);
    expect(error(() => remove([]))).toMatch(/at least one/);
    remove(found.branches);
    expect(r.staleBranches().branches).toEqual([]);
    const undo = r.snapshot().undo!;
    expect(undo.label).toBe('deletion of 2 branches');
    run(r, 'undo', undo.id);
    expect(r.refs.get('refs/heads/squashed')).toBe(squashed);
  });

  it('adds chosen changes to an earlier commit and undoes it', () => {
    const r = published();
    const pushed = r.headOid()!;
    commit(r, 'bird.txt', 'tweet\n', 'target');
    const target = r.headOid()!;
    commit(r, 'dog.txt', 'bark\n', 'later');
    const before = r.headOid()!;
    r.worktree['cat.txt'] = file(30, { 3: 'chosen' });
    r.worktree['dog.txt'] = 'howl\n';
    run(r, 'commit_fixup', target, ['cat.txt']);
    const [later, changed, base] = r.history(5).map((item) => r.store.get(item.oid));
    expect([later, changed].map((c) => c.message.trim())).toEqual(['later', 'target']);
    expect(changed.tree['cat.txt']).toBe(file(30, { 3: 'chosen' }));
    expect(later.tree['dog.txt']).toBe('bark\n');
    expect(base.oid).toBe(pushed);
    expect(r.status().map((f) => f.path)).toEqual(['dog.txt']);
    run(r, 'undo', r.snapshot().undo!.id);
    expect(r.headOid()).toBe(before);
    expect(r.status().map((f) => f.path)).toEqual(['cat.txt', 'dog.txt']);
    // Later commits changed that file, and the first commit is pushed.
    expect(error(() => run(r, 'commit_fixup', target, ['dog.txt']))).toMatch(/do not fit/);
    expect(error(() => run(r, 'commit_fixup', pushed, ['cat.txt']))).toMatch(/already been pushed/);
    expect(r.headOid()).toBe(before);
  });

  it('pulls with changes put aside and back, keeping the stash on a conflict', () => {
    const pull = (ours: Record<number, string>) => {
      const r = published();
      const tip = r.headOid()!;
      r.remote!.refs.set(
        'main',
        r.store.create(
          { ...r.store.get(tip).tree, 'cat.txt': file(30, { 1: 'theirs' }) },
          'theirs',
          [tip],
          me,
        ),
      );
      r.worktree['cat.txt'] = file(30, ours);
      expect(error(() => run(r, 'pull'))).toMatch(/overwritten by merge/);
      return { r, go: () => r.mutate({ action: 'pull', changes: 'move' }) };
    };
    const clean = pull({ 28: 'ours' });
    clean.go();
    expect(clean.r.worktree['cat.txt']).toBe(file(30, { 1: 'theirs', 28: 'ours' }));
    expect(clean.r.status().map((f) => f.index + f.worktree)).toEqual([' M']);
    expect(clean.r.stashes).toEqual([]);

    const conflicted = pull({ 1: 'ours' });
    expect(error(conflicted.go)).toMatch(/Pulled, but some of your changes conflict/);
    expect(conflicted.r.worktree['cat.txt']).toContain('<<<<<<<');
    expect(conflicted.r.stashes).toHaveLength(1);

    // A pull that cannot happen leaves everything in place.
    const { r } = pull({ 28: 'ours' });
    const mine = r.worktree['cat.txt'];
    r.worktree['dog.txt'] = 'bark\n';
    run(r, 'commit_selected', 'diverge', ['dog.txt']);
    expect(error(() => r.mutate({ action: 'pull_ff_only', changes: 'move' }))).toMatch(
      /Not possible to fast-forward/,
    );
    expect(r.worktree['cat.txt']).toBe(mine);
    expect(r.stashes).toEqual([]);
  });
});

it('restores a file from a commit and blames earlier versions', () => {
  const r = repo();
  const first = r.headOid()!;
  const original = r.worktree['cat.txt'];
  r.worktree['cat.txt'] = 'second\n';
  r.mutate({ action: 'commit_selected', value: 'Second', paths: ['cat.txt'] });
  const second = r.headOid()!;
  const line = r.blame('cat.txt').lines[0];
  expect(line.oid).toBe(second);
  expect(r.blame('cat.txt').commits[second].previous).toEqual({ oid: first, file: 'cat.txt' });
  expect(r.blame('cat.txt', first).lines[0].oid).not.toBe(second);

  r.worktree['.git-blame-ignore-revs'] = `# Formatting\n${second}\n`;
  expect(r.blame('cat.txt').ignoring).toBe(true);
  expect(r.blame('cat.txt').lines[0].oid).not.toBe(second);
  delete r.worktree['.git-blame-ignore-revs'];

  const restore = { action: 'file_restore', value: 'cat.txt', base: first };
  r.mutate(restore);
  expect(r.worktree['cat.txt']).toBe(original);
  expect(error(() => r.mutate(restore))).toMatch(/already the same/);
});
