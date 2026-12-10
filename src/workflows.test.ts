import { describe, expect, it } from 'vitest';
import { checksSummary, type Check } from './github';
import { rewriteBlocker, rewriteRange } from './menus';
import { planProblem, suggestedName } from './workflows';
import { readDrag, writeDrag } from './dragging';
import { ObjectStore, SandboxRepo } from './sandbox/repo';
import type { Commit, Snapshot } from './types';

const oid = (n: number) => String(n).padStart(40, '0');
const commit = (n: number, parents: number[]): Commit => ({
  oid: oid(n),
  parents: parents.map(oid),
  author: 'Demo',
  email: 'demo@example.com',
  date: '2026-01-01T00:00:00Z',
  subject: `commit ${n}`,
});
// 1 ← 2 ← 3 ← 4 (tip of main); 2 and later are unpushed.
const history = [commit(4, [3]), commit(3, [2]), commit(2, [1]), commit(1, [])];
const snapshot = (overrides: Partial<Snapshot> = {}): Snapshot => ({
  root: '/r',
  branch: 'main',
  files: [],
  references: [{ name: 'refs/heads/main', oid: oid(4), current: true }],
  stashes: [],
  operation: null,
  upstream: 'origin/main',
  ahead: 3,
  behind: 0,
  remotes: ['origin'],
  unpushed: [oid(4), oid(3), oid(2)],
  defaultBranch: 'main',
  recentBranches: [],
  remoteUrls: {},
  ...overrides,
});

describe('rewriting commits', () => {
  it('lists the commits from the chosen one to the tip, oldest first', () => {
    expect(rewriteRange(history[2], snapshot(), history)?.map((c) => c.subject)).toEqual([
      'commit 2',
      'commit 3',
      'commit 4',
    ]);
  });
  it('refuses root commits, merges as a start and dirty trees, but not pushed history', () => {
    expect(rewriteBlocker(history[2], snapshot(), history)).toBe(false);
    expect(rewriteBlocker(history[3], snapshot(), history)).toMatch(/first commit/);
    expect(rewriteBlocker(history[1], snapshot({ unpushed: [] }), history)).toBe(false);
    expect(
      rewriteBlocker(
        history[2],
        snapshot({ files: [{ path: 'a', originalPath: null, index: '?', worktree: '?' }] }),
        history,
      ),
    ).toMatch(/stash/);
    // Merges on the way are kept; a merge cannot be the starting point.
    const merged = [commit(4, [3, 9]), ...history.slice(1), commit(9, [1])];
    expect(rewriteBlocker(history[2], snapshot(), merged)).toBe(false);
    expect(rewriteBlocker(merged[0], snapshot(), merged)).toMatch(/not a merge/);
  });
  it('needs a kept commit before any squash', () => {
    expect(planProblem([{ action: 'pick' }, { action: 'squash' }])).toBeNull();
    expect(planProblem([{ action: 'drop' }, { action: 'fixup' }, { action: 'pick' }])).toMatch(
      /first kept/,
    );
    expect(planProblem([{ action: 'drop' }])).toMatch(/Keep at least one/);
  });
});

describe('workflow helpers', () => {
  it('summarises checks with failures first', () => {
    const check = (state: Check['state']): Check => ({ name: state, state, url: null });
    expect(checksSummary([])).toBeNull();
    expect(checksSummary([check('success'), check('pending')])).toBe('pending');
    expect(checksSummary([check('pending'), check('failure')])).toBe('failure');
    expect(checksSummary([check('success'), check('skipped')])).toBe('success');
  });
  it('suggests a GitHub-safe repository name', () => {
    expect(suggestedName('My Project (old)')).toBe('My-Project-old');
    expect(suggestedName('  ')).toBe('repository');
  });
  it('round-trips dragged commits and branches, and ignores other data', () => {
    const fake = () => {
      const store = new Map<string, string>();
      return {
        effectAllowed: 'none',
        get types() {
          return [...store.keys()];
        },
        setData: (type: string, value: string) => void store.set(type, value),
        getData: (type: string) => store.get(type) ?? '',
      } as unknown as DataTransfer;
    };
    const data = fake();
    writeDrag(data, { kind: 'commit', oid: oid(5), label: 'Fix it' });
    expect(readDrag(data, true)).toBe(true);
    // Its kind is a type of its own, which places that take only commits look for.
    expect(data.types).toContain('application/x-gitkitten-commit');
    // Several picked commits travel together, but only as full IDs that include its own.
    const several = fake();
    writeDrag(several, { kind: 'commit', oid: oid(5), label: 'Fix it', oids: [oid(4), oid(5)] });
    expect(readDrag(several)).toMatchObject({ oids: [oid(4), oid(5)] });
    for (const oids of [[oid(4)], ['HEAD', oid(5)], [], Array(101).fill(oid(5))]) {
      const bad = fake();
      bad.setData(
        'application/x-gitkitten',
        JSON.stringify({ kind: 'commit', oid: oid(5), label: 'x', oids }),
      );
      expect(readDrag(bad)).toBeNull();
    }
    expect(readDrag(data)).toEqual({ kind: 'commit', oid: oid(5), label: 'Fix it' });
    const other = fake();
    other.setData('application/x-gitkitten', JSON.stringify({ kind: 'ref', name: 'HEAD; rm' }));
    expect(readDrag(other)).toBeNull();
  });
});

describe('sandbox rewrite and force push', () => {
  const me = { name: 'Demo', email: 'demo@example.com' };
  function setup() {
    const store = new ObjectStore();
    const r = new SandboxRepo('/sandbox/test', store, me);
    const base = store.create({ 'a.txt': 'a\n' }, 'base', [], me);
    r.refs.set('refs/heads/main', base);
    r.index = { 'a.txt': 'a\n' };
    r.worktree = { ...r.index };
    const add = (path: string) => {
      r.worktree[path] = `${path}\n`;
      r.mutate({ action: 'commit_selected', value: `add ${path}`, paths: [path] });
      return r.refs.get('refs/heads/main')!;
    };
    return { r, store, base, add };
  }
  it('squashes, reorders and drops', () => {
    const { r, store, base, add } = setup();
    const b = add('b');
    const c = add('c');
    const d = add('d');
    r.mutate({
      action: 'rebase_interactive',
      base,
      plan: [
        { action: 'pick', oid: c },
        { action: 'squash', oid: b },
        { action: 'drop', oid: d },
      ],
    });
    const tip = store.get(r.refs.get('refs/heads/main')!);
    expect(tip.message).toBe('add c\n\nadd b\n');
    expect(tip.parents).toEqual([base]);
    expect(Object.keys(r.worktree).sort()).toEqual(['a.txt', 'b', 'c']);
  });
});
