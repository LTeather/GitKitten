// An in-memory Git repository for the browser sandbox. It mirrors the command
// contracts of src-tauri/src/git.rs closely enough to drive the real UI.
import type {
  Blame,
  Commit,
  CommitDetails,
  Signature,
  Comparison,
  ConflictFile,
  Diff,
  FileChange,
  Linked,
  LostCommit,
  Mutation,
  Snapshot,
  Template,
  Templates,
  StaleBranch,
  StaleBranches,
  StashDetails,
} from '../types';
import { isBinaryContent, lineCounts, lineOps, lines, merge3, patch, withoutHunks } from './diff';
import { isFiltering, passesFilter, type HistoryFilter } from '../historyFilter';

export type Tree = Record<string, string>;
export interface StoredCommit {
  oid: string;
  parents: string[];
  author: string;
  email: string;
  date: number;
  message: string;
  tree: Tree;
}
export interface Person {
  name: string;
  email: string;
}

export const fail = (message: string, code = 'git_failed') => {
  throw { code, message };
};

/** Commits shared by every sandbox repository and the simulated GitHub server. */
export class ObjectStore {
  commits = new Map<string, StoredCommit>();
  private counter = 0;
  /** Commit timestamps move forward even when several are made in one millisecond. */
  private clock = 0;

  create(tree: Tree, message: string, parents: string[], author: Person, date?: number) {
    this.counter++;
    let hash = 0x811c9dc5 ^ this.counter;
    const seed = `${message}${parents.join()}${this.counter}`;
    let oid = '';
    while (oid.length < 40) {
      for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
      oid += hash.toString(16).padStart(8, '0');
    }
    this.clock = Math.max(this.clock + 1, date ?? Date.now());
    const commit: StoredCommit = {
      oid: oid.slice(0, 40),
      parents,
      author: author.name,
      email: author.email,
      date: date ?? this.clock,
      message,
      tree: { ...tree },
    };
    this.commits.set(commit.oid, commit);
    return commit.oid;
  }
  get(oid: string) {
    const commit = this.commits.get(oid);
    if (!commit) fail(`fatal: bad object ${oid}`);
    return commit!;
  }
  ancestors(oid: string) {
    const seen = new Set<string>();
    const queue = [oid];
    while (queue.length) {
      const next = queue.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(...this.get(next).parents);
    }
    return seen;
  }
  isAncestor(ancestor: string, of: string) {
    return this.ancestors(of).has(ancestor);
  }
  mergeBase(a: string, b: string) {
    const fromA = this.ancestors(a);
    const candidates = [...this.ancestors(b)].filter((oid) => fromA.has(oid));
    return candidates.sort((x, y) => this.get(y).date - this.get(x).date)[0] ?? null;
  }
  /** Commits reachable from `tip` but not from `exclude`. */
  only(tip: string, exclude: string | null) {
    const skip = exclude ? this.ancestors(exclude) : new Set<string>();
    return [...this.ancestors(tip)].filter((oid) => !skip.has(oid));
  }
}

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
};
/** The image type the desktop app previews for this file name, if any. */
const imageType = (file: string) => IMAGE_TYPES[file.split('.').pop()?.toLowerCase() ?? ''];
/** A stored file as an image the preview can show: binary files are data URLs already. */
function imageUrl(content: string | null, type: string) {
  if (content === null) return null;
  if (isBinaryContent(content)) return content;
  const bytes = new TextEncoder().encode(content);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:${type};base64,${btoa(binary)}`;
}

/** Merge two trees against a base, file by file. */
export function mergeTrees(
  base: Tree,
  ours: Tree,
  theirs: Tree,
  labels: { ours: string; theirs: string },
) {
  const tree: Tree = {};
  const conflicts = new Map<string, Stages>();
  const worktree: Tree = {};
  for (const path of new Set([
    ...Object.keys(base),
    ...Object.keys(ours),
    ...Object.keys(theirs),
  ])) {
    const [b, o, t] = [base[path] ?? null, ours[path] ?? null, theirs[path] ?? null];
    const merged = merge3(b, o, t, labels);
    if (merged.conflict) {
      conflicts.set(path, { base: b, ours: o, theirs: t });
      if (merged.text !== null) worktree[path] = merged.text;
    } else if (merged.text !== null) {
      tree[path] = merged.text;
      worktree[path] = merged.text;
    }
  }
  return { tree, worktree, conflicts };
}

interface Stages {
  base: string | null;
  ours: string | null;
  theirs: string | null;
}
type Operation =
  | { kind: 'merge'; other: string; label: string }
  /** `rest` are later commits of a multi-commit pick; `orig` is HEAD before it. */
  | { kind: 'cherry-pick'; oid: string; rest?: string[]; orig?: string }
  | { kind: 'revert'; oid: string }
  | { kind: 'rebase'; branch: string; orig: string; todo: string[]; stopped: string };

/** What the last undoable operation changed, like GitKitten's backend journal. */
type UndoEntry = { id: string; label: string } & (
  | { kind: 'head'; branch: string; before: string; after: string; soft: boolean; pulled: boolean }
  | { kind: 'branches'; branches: { name: string; oid: string }[] }
  | { kind: 'tag'; name: string; oid: string; message?: string }
);
/** Mutations that move the current branch, with the undo label for each. */
const UNDO_LABELS: Record<string, (value: string) => string> = {
  merge: (value) => `merge ${value}`,
  pull: () => 'pull',
  pull_ff_only: () => 'pull',
  cherry_pick: () => 'cherry-pick',
  cherry_pick_many: () => 'cherry-pick',
  revert: () => 'revert',
  rebase: (value) => `rebase onto ${value}`,
  rebase_interactive: () => 'rewrite of commits',
  commit_reword: () => 'message edit',
  commit_fixup: () => 'added changes',
  reset_to: () => 'reset',
};
let undoIds = 0;
/** How often `needle` occurs in `text`, as `git log -S` compares. */
const occurrences = (text: string | undefined, needle: string) =>
  text ? text.toLowerCase().split(needle).length - 1 : 0;

const revertMessage = (commit: StoredCommit) =>
  `Revert "${subject(commit.message)}"\n\nThis reverts commit ${commit.oid}.`;

/** The simulated server side of a remote, owned by the GitHub simulation. */
export interface RemoteServer {
  url: string;
  refs: Map<string, string>;
  /** The branch the remote's HEAD names, as a clone records it. */
  defaultBranch?: string;
  /** Tags pushed to the remote, by name. */
  tags?: Map<string, string>;
}

const subject = (message: string) => message.split('\n')[0];
const short = (oid: string) => oid.slice(0, 7);
const sameTree = (a: Tree, b: Tree) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};

/** Where local branches used to point, like the branch logs GitKitten reads for lost commits. */
interface BranchMove {
  oid: string;
  reference: string;
  when: number;
}
/** Refs that note where a branch was whenever it moves or is deleted. */
class TrackedRefs extends Map<string, string> {
  moves: BranchMove[] = [];
  /** Start from existing refs, which have not moved yet. */
  static from(refs: Map<string, string>) {
    const tracked = new TrackedRefs();
    for (const [name, oid] of refs) Map.prototype.set.call(tracked, name, oid);
    return tracked;
  }
  set(name: string, oid: string) {
    this.note(name, oid);
    return super.set(name, oid);
  }
  delete(name: string) {
    this.note(name, null);
    return super.delete(name);
  }
  private note(name: string, next: string | null) {
    const before = this.get(name);
    if (!before || before === next || !name.startsWith('refs/heads/')) return;
    this.moves.push({ oid: before, reference: name.slice('refs/heads/'.length), when: Date.now() });
    this.moves.splice(0, this.moves.length - 500);
  }
}

export class SandboxRepo {
  private tracked = new TrackedRefs();
  /** Branches, tags and remote branches. Any map given is tracked from then on. */
  get refs(): Map<string, string> {
    return this.tracked;
  }
  set refs(refs: Map<string, string>) {
    this.tracked = refs instanceof TrackedRefs ? refs : TrackedRefs.from(refs);
  }
  head: { branch: string } | { detached: string } = { branch: 'main' };
  index: Tree = {};
  worktree: Tree = {};
  conflicts = new Map<string, Stages>();
  operation: Operation | null = null;
  /** Annotated tags' messages, by tag name. */
  tagMessages = new Map<string, string>();
  undoEntry: UndoEntry | null = null;
  bisectState: {
    bad: string;
    good: string[];
    skipped: string[];
    /** Where HEAD was before bisecting, to return to on reset. */
    branch: string | null;
    orig: string;
  } | null = null;
  stashes: { message: string; index: Tree; worktree: Tree; base?: Tree; oid?: string }[] = [];
  upstreams = new Map<string, string>();
  remote: RemoteServer | null = null;
  /** Remotes besides origin: names and URLs only, since the sandbox fetches from origin. */
  otherRemotes = new Map<string, string>();
  /** Finds a simulated GitHub repository by URL, so origin can be added later. */
  resolveRemote: (url: string) => RemoteServer | null = () => null;
  /** Linked worktrees: folders with their own checked-out branch. */
  worktrees: { path: string; branch: string }[] = [];
  submodules: Linked['submodules'] = [];
  lfsPatterns = new Set<string>();
  /** Checked-out branches, newest first, like the reflog GitKitten reads. */
  recent: string[] = [];

  constructor(
    public root: string,
    public store: ObjectStore,
    public user: Person,
  ) {}

  /**
   * Open one of this repository's linked worktrees: its own checkout and
   * working files, sharing branches, tags and remotes with this one.
   */
  openWorktree(path: string): SandboxRepo {
    const entry =
      this.worktrees.find((item) => item.path === path) ??
      fail(`fatal: not a git repository: ${path}`);
    const linked = new SandboxRepo(path, this.store, this.user);
    linked.refs = this.refs;
    linked.upstreams = this.upstreams;
    linked.remote = this.remote;
    linked.otherRemotes = this.otherRemotes;
    linked.resolveRemote = this.resolveRemote;
    linked.mainWorktree = this;
    linked.head = { branch: entry.branch };
    const oid = this.refs.get(`refs/heads/${entry.branch}`);
    const tree = oid ? this.store.get(oid).tree : {};
    linked.index = { ...tree };
    linked.worktree = { ...tree };
    return linked;
  }
  /** For a linked worktree, the repository it was added from. */
  mainWorktree: SandboxRepo | null = null;

  // ----- reading -----------------------------------------------------------

  headOid(): string | null {
    return 'branch' in this.head
      ? (this.refs.get(`refs/heads/${this.head.branch}`) ?? null)
      : this.head.detached;
  }
  headTree(): Tree {
    const oid = this.headOid();
    return oid ? this.store.get(oid).tree : {};
  }
  branch() {
    return 'branch' in this.head ? this.head.branch : null;
  }
  resolve(name: string): string {
    if (/^[0-9a-f]{40}$/.test(name) && this.store.commits.has(name)) return name;
    if (name === 'HEAD') {
      const oid = this.headOid();
      if (oid) return oid;
    }
    for (const candidate of [
      name,
      `refs/heads/${name}`,
      `refs/tags/${name}`,
      `refs/remotes/${name}`,
    ]) {
      const oid = this.refs.get(candidate);
      if (oid) return oid;
    }
    return fail(
      `fatal: '${name}' is not a commit and a branch cannot be created from it`,
      'invalid_ref',
    );
  }

  status(): FileChange[] {
    const head = this.headTree();
    const paths = new Set([
      ...Object.keys(head),
      ...Object.keys(this.index),
      ...Object.keys(this.worktree),
      ...this.conflicts.keys(),
    ]);
    const files: FileChange[] = [];
    for (const path of [...paths].sort()) {
      const stages = this.conflicts.get(path);
      if (stages) {
        const code = stages.ours === null ? 'DU' : stages.theirs === null ? 'UD' : 'UU';
        files.push({ path, originalPath: null, index: code[0], worktree: code[1] });
        continue;
      }
      const [h, i, w] = [head[path], this.index[path], this.worktree[path]];
      let x = ' ';
      let y = ' ';
      if (i === undefined && h === undefined) {
        if (w === undefined) continue;
        const ignored = (this.worktree['.gitignore'] ?? '').split('\n').some((line) => {
          if (!line || line.startsWith('#')) return false;
          const pattern = line.replace(/\\(.)/g, '$1');
          if (pattern.startsWith('*.')) return path.split('/').pop()!.endsWith(pattern.slice(1));
          const literal = pattern.replace(/^\//, '');
          return literal.endsWith('/') ? path.startsWith(literal) : path === literal;
        });
        if (ignored && path !== '.gitignore') continue;
        x = y = '?';
      } else {
        x = h === undefined ? 'A' : i === undefined ? 'D' : h === i ? ' ' : 'M';
        y = i === undefined ? ' ' : w === undefined ? 'D' : w === i ? ' ' : 'M';
      }
      if (x === ' ' && y === ' ') continue;
      files.push({
        path,
        originalPath: null,
        index: x,
        worktree: y,
        ...lineCounts(h ?? null, w ?? null),
      });
    }
    return files;
  }

  snapshot(): Snapshot {
    const branch = this.branch();
    const upstream = branch ? this.upstreams.get(branch) : undefined;
    const upstreamOid = upstream ? this.refs.get(`refs/remotes/${upstream}`) : undefined;
    const headOid = this.headOid();
    const count = (tip: string | null | undefined, exclude: string | null | undefined) =>
      tip ? this.store.only(tip, exclude ?? null).length : 0;
    const order = (name: string) =>
      name.startsWith('refs/heads/') ? 0 : name.startsWith('refs/remotes/') ? 1 : 2;
    return {
      root: this.root,
      branch: branch ?? 'Detached HEAD',
      files: this.status(),
      references: [...this.refs]
        .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
        .map(([name, oid]) => ({
          name,
          oid,
          current: branch !== null && name === `refs/heads/${branch}`,
          date: new Date(this.store.get(oid).date).toISOString(),
        })),
      stashes: this.stashes.map((stash, index) => ({
        name: `stash@{${index}}`,
        message: stash.message,
      })),
      operation: this.operation?.kind ?? null,
      upstream: upstreamOid ? upstream! : null,
      ahead: upstreamOid ? count(headOid, upstreamOid) : 0,
      behind: upstreamOid ? count(upstreamOid, headOid) : 0,
      remotes: [...(this.remote ? ['origin'] : []), ...this.otherRemotes.keys()],
      remoteUrls: {
        ...(this.remote ? { origin: this.remote.url } : {}),
        ...Object.fromEntries(this.otherRemotes),
      },
      unpushed: this.unpushed(),
      defaultBranch: this.remote?.defaultBranch ?? null,
      recentBranches: this.recent.filter((name) => this.refs.has(`refs/heads/${name}`)).slice(0, 5),
      bisect: this.bisectSnapshot(),
      undo: this.undoSnapshot(),
    };
  }

  /** Commits on local branches or HEAD that no remote branch has, newest first. */
  private unpushed(): string[] {
    if (!this.remote) return [];
    const pushed = new Set<string>();
    const local = new Set<string>();
    for (const [name, oid] of this.refs) {
      if (name.startsWith('refs/remotes/'))
        for (const ancestor of this.store.ancestors(oid)) pushed.add(ancestor);
      else if (name.startsWith('refs/heads/'))
        for (const ancestor of this.store.ancestors(oid)) local.add(ancestor);
    }
    const head = this.headOid();
    if (head) for (const ancestor of this.store.ancestors(head)) local.add(ancestor);
    return [...local]
      .filter((oid) => !pushed.has(oid))
      .sort((a, b) => this.store.get(b).date - this.store.get(a).date)
      .slice(0, 500);
  }

  /** Commits on `reference` that HEAD does not have: what a merge brings in. */
  mergeCount(reference: string): number {
    return this.store.only(this.resolve(reference), this.headOid()).length;
  }
  mergePreflight(target: string) {
    if (this.operation) fail('Finish the current Git operation before checking a possible merge.');
    if (
      !this.refs.has(target) ||
      !/^refs\/(heads|remotes)\//.test(target) ||
      target.endsWith('/HEAD')
    )
      fail('Choose a listed local or remote branch.', 'invalid_ref');
    const head = this.headOid() ?? fail('Create a commit before checking a merge.');
    const other = this.resolve(target),
      base = this.store.mergeBase(head, other);
    if (!base) fail('The branches have no common history.');
    const merged = mergeTrees(
      this.store.get(base).tree,
      this.store.get(head).tree,
      this.store.get(other).tree,
      { ours: 'HEAD', theirs: target },
    );
    const files = [...merged.conflicts.keys()].sort();
    return {
      head,
      target: other,
      clean: files.length === 0,
      count: files.length,
      files: files.slice(0, 200),
    };
  }
  /** Pull request and issue templates at HEAD, found where GitHub looks for them. */
  templates(): Templates {
    const tree = this.headTree();
    const pull: Template[] = [];
    const issue: Template[] = [];
    for (const path of Object.keys(tree).sort()) {
      const lower = path.toLowerCase();
      const name = (path.split('/').pop() ?? path).replace(/\.md$/i, '').replace(/[_-]/g, ' ');
      if (/^(docs\/|\.github\/)?pull_request_template(\.md|\/[^/]+\.md)?$/.test(lower))
        pull.push({ name, body: tree[path] });
      else if (/^\.github\/issue_template\/[^/]+\.md$/.test(lower)) {
        const front = /^---\n([\s\S]*?)\n---\n?/.exec(tree[path]);
        const field = (key: string) =>
          front?.[1]
            .split('\n')
            .find((line) => line.startsWith(`${key}:`))
            ?.slice(key.length + 1)
            .trim()
            .replace(/^["']|["']$/g, '')
            .trim() || null;
        issue.push({
          name: field('name') ?? name,
          about: field('about'),
          title: field('title'),
          body: tree[path].slice(front?.[0].length ?? 0).replace(/^\n+/, ''),
        });
      }
    }
    return { pull, issue, commit: null };
  }
  history(
    limit: number,
    reference?: string | null,
    file?: string | null,
    hidden: string[] = [],
  ): Commit[] {
    if (file) {
      let oid = reference ? this.resolve(reference) : this.headOid();
      let path = file;
      const selected: StoredCommit[] = [];
      while (oid && selected.length < limit) {
        const commit = this.store.get(oid);
        // Like Git's simplified file history, follow a TREESAME merge parent
        // when the path came unchanged from that side of a merge.
        const parentOid =
          commit.parents.find(
            (parent) => this.store.get(parent).tree[path] === commit.tree[path],
          ) ?? commit.parents[0];
        const parent = parentOid ? this.store.get(parentOid).tree : {};
        if (parent[path] !== commit.tree[path]) {
          selected.push(commit);
          if (parent[path] === undefined && commit.tree[path] !== undefined) {
            const old = Object.keys(parent).find(
              (name) => commit.tree[name] === undefined && parent[name] === commit.tree[path],
            );
            if (old) path = old;
          }
        }
        oid = parentOid ?? null;
      }
      return selected.map((commit) => ({
        ...commit,
        date: new Date(commit.date).toISOString(),
        subject: subject(commit.message),
      }));
    }
    const starts = reference
      ? [this.resolve(reference)]
      : [
          ...new Set(
            [
              ...[...this.refs]
                .filter(
                  ([name]) =>
                    !hidden.some((item) =>
                      item.endsWith('/*') ? name.startsWith(item.slice(0, -1)) : item === name,
                    ),
                )
                .map(([, oid]) => oid),
              this.headOid(),
            ].filter((oid): oid is string => !!oid),
          ),
        ];
    const all = new Set<string>();
    for (const start of starts) for (const oid of this.store.ancestors(start)) all.add(oid);
    return [...all]
      .map((oid) => this.store.get(oid))
      .sort((a, b) => b.date - a.date)
      .slice(0, limit)
      .map((commit) => ({
        oid: commit.oid,
        parents: commit.parents,
        author: commit.author,
        email: commit.email,
        date: new Date(commit.date).toISOString(),
        subject: subject(commit.message),
      }));
  }

  /**
   * Like git log --fixed-strings --grep/--author over every ref, plus an
   * abbreviated commit ID: matches beyond the loaded history, newest first.
   */
  search(query: string, content = false, filter: HistoryFilter = {}): Commit[] {
    const needle = query.trim().toLowerCase();
    if (!needle && (content || !isFiltering(filter))) return [];
    const all = this.history(Number.MAX_SAFE_INTEGER).filter((commit) =>
      passesFilter(commit, filter),
    );
    if (!needle) return all.slice(0, 200);
    if (content)
      // Like git log -S: commits that change how often the text occurs in a file.
      return all
        .filter((commit) => {
          const stored = this.store.get(commit.oid);
          const parent = stored.parents[0] ? this.store.get(stored.parents[0]).tree : {};
          const paths = new Set([...Object.keys(parent), ...Object.keys(stored.tree)]);
          return [...paths].some(
            (path) => occurrences(parent[path], needle) !== occurrences(stored.tree[path], needle),
          );
        })
        .slice(0, 200);
    const id = /^[0-9a-f]{4,40}$/.test(needle);
    return all
      .filter((commit) => {
        const stored = this.store.get(commit.oid);
        return (
          stored.message.toLowerCase().includes(needle) ||
          // As in Git, a chosen author replaces matching the text against authors.
          (!filter.author &&
            (commit.author.toLowerCase().includes(needle) ||
              commit.email.toLowerCase().includes(needle))) ||
          (id && commit.oid.startsWith(needle))
        );
      })
      .slice(0, 200);
  }

  /** Tags on commits HEAD contains that origin does not have, by name. */
  unpushedTags(): string[] {
    if (!this.remote) return [];
    const head = this.headOid();
    if (!head) return [];
    const reachable = new Set(this.store.ancestors(head));
    const remoteTags = this.remote.tags ?? new Map<string, string>();
    return [...this.refs]
      .filter(([name, oid]) => name.startsWith('refs/tags/') && reachable.has(oid))
      .map(([name]) => name.slice('refs/tags/'.length))
      .filter((name) => !remoteTags.has(name))
      .sort();
  }

  /** Worktrees (this one first), with no submodules or LFS in the sandbox. */
  linked(): Linked {
    // A linked worktree lists the same worktrees as the repository it came from.
    if (this.mainWorktree) {
      const listed = this.mainWorktree.linked();
      return {
        ...listed,
        worktrees: listed.worktrees.map((worktree) => ({
          ...worktree,
          ...(worktree.path === this.root ? { head: this.headOid(), branch: this.branch() } : {}),
          current: worktree.path === this.root,
        })),
      };
    }
    const head = this.headOid();
    return {
      worktrees: [
        {
          path: this.root,
          head,
          branch: this.branch(),
          main: true,
          current: true,
          locked: false,
          prunable: false,
        },
        ...this.worktrees.map(({ path, branch }) => ({
          path,
          head: this.refs.get(`refs/heads/${branch}`) ?? null,
          branch,
          main: false,
          current: false,
          locked: false,
          prunable: false,
        })),
      ],
      submodules: this.submodules.map((item) => ({ ...item })),
      lfs: {
        installed: true,
        used: this.lfsPatterns.size > 0,
        tracking: [...this.lfsPatterns].join('\n'),
      },
    };
  }

  /** Compare two branches like a pull request: commits each lacks, and head's files. */
  /**
   * Compare like git.rs: from the merge base, or `direct`ly from `base`; without
   * `head`, the working files against `base`, with HEAD's commits.
   */
  compare(base: string, head: string | null, direct = false): Comparison {
    const working = head === null;
    const [from, to] = [
      this.resolve(base),
      working ? (this.headOid() ?? fail('fatal: You have no commits yet.')) : this.resolve(head),
    ];
    const listed = (oids: string[]) =>
      oids
        .map((oid) => this.store.get(oid))
        .sort((a, b) => b.date - a.date)
        .map((commit) => ({
          oid: commit.oid,
          parents: commit.parents,
          author: commit.author,
          email: commit.email,
          date: new Date(commit.date).toISOString(),
          subject: subject(commit.message),
        }));
    const mergeBase = this.store.mergeBase(from, to);
    const start = direct || working ? from : mergeBase;
    const before = start ? this.store.get(start).tree : {};
    const after = working ? this.worktree : this.store.get(to).tree;
    const files: FileChange[] = [];
    if (start)
      for (const path of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
        const [old, now] = [before[path] ?? null, after[path] ?? null];
        if (old === now) continue;
        files.push({
          path,
          originalPath: null,
          index: old === null ? 'A' : now === null ? 'D' : 'M',
          worktree: ' ',
          ...lineCounts(old, now),
        });
      }
    return {
      base: from,
      head: to,
      mergeBase,
      from: start,
      working,
      ahead: listed(this.store.only(to, from)),
      behind: listed(this.store.only(from, to)),
      files,
    };
  }

  /** Who last changed each line of a file, now or in commit `at`, following first parents. */
  blame(path: string, at?: string): Blame {
    const zero = '0'.repeat(40);
    const chain: string[] = [];
    const tip = at ?? this.headOid();
    for (let oid = tip; oid; oid = this.store.get(oid).parents[0] ?? null) chain.unshift(oid);
    let text = '';
    let owners: string[] = [];
    const list = this.worktree['.git-blame-ignore-revs'];
    const ignored = new Set(list?.split('\n').map((line) => line.replace(/#.*/, '').trim()));
    const advance = (next: string, owner: string) => {
      const kept: string[] = [];
      let index = 0;
      // Lines an ignored commit replaced keep their owners.
      let added = 0;
      let removed: string[] = [];
      const settle = () => {
        for (let i = 0; i < added; i++)
          kept.push((ignored.has(owner) ? removed[i] : undefined) ?? owner);
        added = 0;
        removed = [];
      };
      for (const op of lineOps(text, next)) {
        if (op.kind === '+') added++;
        else if (op.kind === ' ') {
          settle();
          kept.push(owners[index++]);
        } else removed.push(owners[index++]);
      }
      settle();
      text = next;
      owners = kept;
    };
    for (const oid of chain) advance(this.store.get(oid).tree[path] ?? '', oid);
    const version = at ? this.store.get(at).tree[path] : this.worktree[path];
    const current = version ?? fail(`fatal: no such path '${path}' in ${at ?? 'HEAD'}`);
    if (!at) advance(current, zero);
    const previous = (oid: string | null | undefined) =>
      oid && this.store.get(oid).tree[path] !== undefined ? { oid, file: path } : null;
    const commits: Blame['commits'] = {};
    for (const oid of new Set(owners)) {
      if (oid === zero) {
        commits[oid] = {
          author: 'Not Committed Yet',
          time: Math.floor(Date.now() / 1000),
          summary: 'Version of ' + path + ' from the working tree',
          previous: previous(tip),
        };
        continue;
      }
      const commit = this.store.get(oid);
      commits[oid] = {
        author: commit.author,
        time: Math.floor(commit.date / 1000),
        summary: subject(commit.message),
        previous: previous(commit.parents[0]),
      };
    }
    return {
      ignoring: list !== undefined,
      lines: lines(current).map((line, index) => ({
        oid: owners[index],
        text: line.replace(/\n$/, ''),
      })),
      commits,
    };
  }

  /** The sample's own commits are signed with an SSH key; other people's are not. */
  signature(oid: string): Signature | null {
    const commit = this.store.get(oid);
    if (commit.email !== 'demo-kitten@example.com') return null;
    return {
      state: 'good',
      signer: `${commit.author} <${commit.email}>`,
      key: 'SHA256:sandbox-key',
    };
  }
  details(oid: string): CommitDetails {
    const commit = this.store.get(oid);
    const parent = commit.parents[0] ? this.store.get(commit.parents[0]).tree : {};
    const files: FileChange[] = [];
    for (const path of [...new Set([...Object.keys(parent), ...Object.keys(commit.tree)])].sort()) {
      const [before, after] = [parent[path] ?? null, commit.tree[path] ?? null];
      if (before === after) continue;
      files.push({
        path,
        originalPath: null,
        index: before === null ? 'A' : after === null ? 'D' : 'M',
        worktree: ' ',
        ...lineCounts(before, after),
      });
    }
    return { message: commit.message, files };
  }

  stashDetails(name: string): StashDetails {
    const stash = this.stashes[Number(name.match(/^stash@\{(\d+)\}$/)?.[1] ?? -1)];
    if (!stash) return fail('Stash no longer exists.', 'invalid_request');
    if (!stash.oid) {
      const base = this.store.create(stash.base ?? stash.index, 'Stash base', [], this.user);
      stash.oid = this.store.create(stash.worktree, stash.message, [base], this.user);
    }
    return { oid: stash.oid, ...this.details(stash.oid) };
  }

  diff(
    file: string,
    source: string,
    oid?: string | null,
    context = 3,
    ignoreWhitespace = false,
  ): Diff {
    const head = this.headTree();
    const [before, after] = ((): [string | null, string | null] => {
      switch (source) {
        case 'untracked':
          return [null, this.worktree[file] ?? fail(`${file} no longer exists.`)];
        case 'working':
          return [head[file] ?? null, this.worktree[file] ?? null];
        case 'staged':
          return [head[file] ?? null, this.index[file] ?? null];
        case 'unstaged':
          return [this.index[file] ?? null, this.worktree[file] ?? null];
        case 'compare': {
          // "<from>.." compares the working file.
          const [from, to] = (oid ?? '').split('..');
          if (!from || to === undefined) return fail('Choose what to compare.', 'invalid_request');
          const old = this.store.get(from).tree;
          const now = to ? this.store.get(to).tree : this.worktree;
          return [old[file] ?? null, now[file] ?? null];
        }
        case 'stash':
        case 'commit': {
          const commit = this.store.get(oid ?? '');
          const parent = commit.parents[0] ? this.store.get(commit.parents[0]).tree : {};
          return [parent[file] ?? null, commit.tree[file] ?? null];
        }
        default:
          return fail('Unknown diff source', 'invalid_request');
      }
    })();
    // Like the desktop app: images by their extension, other binary files without text.
    const kind = imageType(file);
    if (kind)
      return {
        text: '',
        binary: true,
        truncated: false,
        image: { before: imageUrl(before, kind), after: imageUrl(after, kind) },
      };
    if (isBinaryContent(before) || isBinaryContent(after))
      return { text: 'Binary file — no text preview available.', binary: true, truncated: false };
    const text =
      source === 'untracked'
        ? (after ?? '')
        : patch(file, before, after, context, ignoreWhitespace);
    return { text, binary: false, truncated: false };
  }

  conflictFile(file: string): ConflictFile {
    const stages = this.conflicts.get(file);
    if (!stages) return fail(`${file} is no longer conflicted.`, 'not_conflicted');
    return {
      text: this.worktree[file] ?? null,
      binary: false,
      tooLarge: false,
      ours: stages.ours !== null,
      theirs: stages.theirs !== null,
      versions: { base: stages.base, current: stages.ours, incoming: stages.theirs },
    };
  }

  // ----- writing helpers ---------------------------------------------------

  private setHead(oid: string) {
    if ('branch' in this.head) this.refs.set(`refs/heads/${this.head.branch}`, oid);
    else this.head = { detached: oid };
  }
  /** Make index and worktree match `tree`. Work out `keep` before moving HEAD. */
  private reset(tree: Tree, keep = this.untracked()) {
    this.index = { ...tree };
    this.worktree = { ...tree, ...keep };
    this.conflicts.clear();
  }
  private untracked(): Tree {
    const head = this.headTree();
    return Object.fromEntries(
      Object.entries(this.worktree).filter(
        ([path]) => head[path] === undefined && this.index[path] === undefined,
      ),
    );
  }
  private commit(tree: Tree, message: string, parents: string[], author = this.user) {
    const oid = this.store.create(tree, message, parents, author);
    this.setHead(oid);
    return oid;
  }
  /** Only the unpushed, single-parent tip may be undone or amended. */
  private checkRewritable(value: string, verb: string) {
    if (!/^[0-9a-f]{40}$/.test(value)) fail('Expected a full commit object ID', 'invalid_oid');
    if (this.headOid() !== value)
      fail('This is no longer the latest commit. Refresh and try again.', 'stale_request');
    const parents = this.store.get(value).parents;
    if (!parents.length)
      fail(`The first commit in a repository cannot be ${verb}.`, 'invalid_request');
    if (parents.length > 1)
      fail(`Merge commits cannot be ${verb}. Revert the merge instead.`, 'invalid_request');
    for (const [name, oid] of this.refs)
      if (name.startsWith('refs/remotes/') && this.store.isAncestor(value, oid))
        fail(
          'This commit has already been pushed. Revert it instead, so everyone keeps the same history.',
          'already_pushed',
        );
  }
  /**
   * Give a commit on the current branch a new message, recreating it and every
   * later commit descending from it with the same trees and authors. A pushed
   * commit needs `allowPushed`, the user's confirmation.
   */
  private reword(oid: string, message: string, allowPushed = false) {
    if (!message.trim()) fail('A commit message is required.', 'invalid_request');
    return this.replaceCommit(
      oid,
      allowPushed
        ? null
        : 'This commit has already been pushed. Changing its message rewrites shared history; confirm to continue, then force push.',
      (commit) => ({ message: commit.oid === oid ? `${message.trimEnd()}\n` : commit.message }),
    );
  }
  /** Add the chosen working changes to an earlier commit, and so to every later one. */
  private fixup(oid: string, request: Mutation) {
    if (!request.paths?.length) fail('Select the changes to add.', 'invalid_request');
    const before = this.headTree();
    const selected = this.selectedTree(request);
    const output = this.replaceCommit(
      oid,
      'This commit has already been pushed. Make a new commit instead.',
      (commit) => {
        const merged = mergeTrees(before, commit.tree, selected, { ours: '', theirs: '' });
        if (merged.conflicts.size)
          fail(
            `These changes do not fit ${short(commit.oid)} (${subject(commit.message)}), because later commits changed the same lines. Nothing was changed.`,
            'fixup_conflict',
          );
        return { tree: merged.tree };
      },
    );
    this.stageSelected(request.paths!, selected);
    return output;
  }
  /** Replace a commit of the current branch, and those after it, with changed copies. */
  private replaceCommit(
    oid: string,
    /** Why a pushed commit is refused, or null to allow it. */
    pushed: string | null,
    change: (commit: StoredCommit) => Partial<Pick<StoredCommit, 'tree' | 'message'>>,
  ) {
    if (!/^[0-9a-f]{40}$/.test(oid)) fail('Expected a full commit object ID', 'invalid_oid');
    const branch =
      this.branch() ?? fail('Check out a branch to edit its commits.', 'invalid_request');
    const head = this.headOid() ?? fail('fatal: You have no commits yet.');
    if (!this.store.isAncestor(oid, head))
      fail("Choose a commit from the current branch's history.", 'invalid_request');
    if (pushed)
      for (const [name, tip] of this.refs)
        if (name.startsWith('refs/remotes/') && this.store.isAncestor(oid, tip))
          fail(pushed, 'already_pushed');
    // Commits between it and the tip that descend from it, parents first.
    const later = this.store.only(head, oid).filter((commit) => this.store.isAncestor(oid, commit));
    const rewritten = new Map<string, string>();
    const copy = (commit: string): string => {
      const done = rewritten.get(commit);
      if (done) return done;
      if (commit !== oid && !later.includes(commit)) return commit;
      const original = this.store.get(commit);
      const parents = original.parents.map(copy);
      const { tree, message } = { ...original, ...change(original) };
      const next = this.store.create(
        tree,
        message,
        parents,
        { name: original.author, email: original.email },
        original.date,
      );
      rewritten.set(commit, next);
      return next;
    };
    this.refs.set(`refs/heads/${branch}`, copy(head));
    return '';
  }
  /** The last commit's files with the chosen files, or parts of them, changed. */
  private selectedTree(request: Mutation): Tree {
    if (this.conflicts.size) fail('Resolve all conflicts before committing.', 'conflicts');
    const status = this.status();
    const tree = { ...this.headTree() };
    for (const path of request.paths ?? []) {
      if (!status.some((file) => file.path === path))
        fail(
          'A selected file is no longer in the change list. Refresh and retry.',
          'stale_selection',
        );
      const partOf = request.hunks?.find((item) => item.path === path);
      const exclude = partOf?.exclude ?? [];
      const lines = partOf?.lines ?? [];
      const current = this.worktree[path];
      if (exclude.length || lines.length) {
        const original = this.headTree()[path];
        if (original === undefined || current === undefined)
          fail(`${path} cannot be committed in parts. Select the whole file.`, 'invalid_request');
        const partial = withoutHunks(original, current!, exclude, lines);
        if (partial === null)
          fail(
            `${path} changed since you chose its hunks. Review the file and try again.`,
            'stale_selection',
          );
        if (partial === original)
          fail(`Choose at least one change in ${path}, or leave the file out.`, 'invalid_request');
        tree[path] = partial!;
      } else if (current === undefined) delete tree[path];
      else tree[path] = current;
    }
    return tree;
  }
  private stageSelected(paths: string[], tree: Tree) {
    for (const path of paths) {
      if (tree[path] === undefined) delete this.index[path];
      else this.index[path] = tree[path];
    }
  }
  /** Local branches that were merged, or whose branch on the remote is gone. */
  /** Commits a branch used to point at that no ref, HEAD included, reaches any more. */
  lostCommits(): LostCommit[] {
    const { moves } = this.tracked;
    const tips = [...this.refs.values(), this.headOid() ?? []].flat();
    const reachable = new Set(tips.flatMap((tip) => [...this.store.ancestors(tip)]));
    const lost = new Map<string, BranchMove>();
    for (const move of [...moves].reverse())
      if (!reachable.has(move.oid) && !lost.has(move.oid)) lost.set(move.oid, move);
    return [...lost.values()].slice(0, 200).map(({ oid, reference, when }) => {
      const commit = this.store.get(oid);
      return {
        oid,
        subject: commit.message.split('\n')[0],
        author: commit.author,
        date: new Date(commit.date).toISOString(),
        seen: new Date(when).toISOString(),
        reference,
        left: null,
      };
    });
  }
  staleBranches(): StaleBranches {
    const named = (name: string) => this.refs.has(`refs/heads/${name}`);
    const base = this.remote?.defaultBranch ?? ['main', 'master'].find(named) ?? null;
    const bases = [`refs/heads/${base}`, `refs/remotes/origin/${base}`].flatMap(
      (name) => this.refs.get(name) ?? [],
    );
    const main = this.mainWorktree ?? this;
    const used = [this.branch(), main.branch(), ...main.worktrees.map((item) => item.branch)];
    const remotes = [...this.refs].filter(([name]) => name.startsWith('refs/remotes/'));
    const safe = [...bases, ...remotes.map(([, oid]) => oid)];
    const branches: StaleBranch[] = [];
    for (const [ref, oid] of [...this.refs].sort(([a], [b]) => a.localeCompare(b))) {
      if (!ref.startsWith('refs/heads/')) continue;
      const name = ref.slice('refs/heads/'.length);
      const upstream = this.upstreams.get(name);
      const merged = bases.some((tip) => this.store.isAncestor(oid, tip));
      const gone = !!upstream && !this.refs.has(`refs/remotes/${upstream}`);
      if (!(merged || gone) || name === base || used.includes(name)) continue;
      const kept = new Set(safe.flatMap((tip) => [...this.store.ancestors(tip)]));
      branches.push({
        name,
        oid,
        date: new Date(this.store.get(oid).date).toISOString(),
        merged,
        gone,
        unmerged: [...this.store.ancestors(oid)].filter((commit) => !kept.has(commit)).length,
      });
    }
    return { base, branches };
  }
  /**
   * Squash, reorder or drop the branch's unpushed commits after `base`,
   * replaying them in `plan`'s order. The sandbox refuses an order that would
   * conflict rather than stopping halfway.
   */
  private rewrite(base: string, plan: NonNullable<Mutation['plan']>, allowPushed = false) {
    if (!/^[0-9a-f]{40}$/.test(base)) fail('Expected a full commit object ID', 'invalid_oid');
    const branch =
      this.branch() ?? fail('Check out a branch before rewriting its commits.', 'invalid_request');
    if (this.status().length)
      fail('Commit or stash your changes before rewriting commits.', 'invalid_request');
    const head = this.headOid() ?? fail('fatal: You have no commits yet.');
    if (!this.store.isAncestor(base, head))
      fail("Choose a commit from the current branch's history.", 'invalid_request');
    const all = this.store.only(head, base);
    const merges = all.filter((oid) => this.store.get(oid).parents.length > 1);
    const commits = merges.length ? this.firstParentLine(head, base) : all;
    if (!allowPushed)
      for (const [name, tip] of this.refs)
        if (name.startsWith('refs/remotes/') && all.some((oid) => this.store.isAncestor(oid, tip)))
          fail(
            'Some of these commits have already been pushed. Rewriting them changes shared history; confirm to continue, then force push.',
            'already_pushed',
          );
    if (merges.length) {
      if (plan.map((step) => step.oid).join() !== commits.join())
        fail('Commits cannot be reordered across a merge. Keep their order.', 'invalid_request');
      if (plan.some((step) => merges.includes(step.oid) && step.action !== 'pick'))
        fail('Merge commits can only be kept.', 'invalid_request');
    }
    const planned = plan.map((step) => step.oid).sort();
    if (!commits.length || planned.join() !== [...commits].sort().join())
      fail('The branch changed since you opened this. Close it and try again.', 'stale_request');
    const firstKept = plan.find((step) => step.action !== 'drop');
    if (!firstKept) fail('Keep at least one commit.', 'invalid_request');
    if (firstKept!.action !== 'pick')
      fail('The first kept commit cannot be squashed into an earlier one.', 'invalid_request');
    let tip = base;
    for (const step of plan) {
      if (step.action === 'drop') continue;
      const commit = this.store.get(step.oid);
      const picked = this.pick(step.oid, this.store.get(tip).tree);
      if (picked.conflicts.size)
        fail(
          `Applying ${short(step.oid)} (${subject(commit.message)}) in this order conflicts. The browser sandbox keeps your commits as they were; try another order.`,
          'invalid_request',
        );
      if (step.action === 'pick') {
        tip = this.store.create(
          picked.tree,
          commit.message,
          [tip, ...commit.parents.slice(1)],
          { name: commit.author, email: commit.email },
          commit.date,
        );
      } else {
        // Squash and fixup fold into the commit above, keeping its author.
        const above = this.store.get(tip);
        const message =
          step.action === 'squash'
            ? `${above.message.trimEnd()}

${commit.message.trimEnd()}
`
            : above.message;
        tip = this.store.create(
          picked.tree,
          message,
          above.parents,
          { name: above.author, email: above.email },
          above.date,
        );
      }
    }
    this.refs.set(`refs/heads/${branch}`, tip);
    this.reset(this.store.get(tip).tree, {});
    return '';
  }
  /** The other local branch a cherry-pick goes to, when it is not the current one. */
  private cherryPickTarget(request: Mutation) {
    const target = request.target;
    return ['cherry_pick', 'cherry_pick_many'].includes(request.action) &&
      target &&
      target !== this.branch()
      ? target
      : undefined;
  }
  private requireClean(action: string) {
    if (this.status().some((file) => file.index !== '?'))
      fail(
        `error: Your local changes would be overwritten by ${action}.\nCommit or stash them first.`,
      );
  }
  /** Apply a merge result; returns a Git-style conflict error message, if any. */
  private applyMerge(result: ReturnType<typeof mergeTrees>, what: string) {
    const untracked = this.untracked();
    this.index = { ...result.tree };
    this.worktree = { ...untracked, ...result.worktree };
    this.conflicts = result.conflicts;
    if (!result.conflicts.size) return null;
    return [
      ...[...result.conflicts.keys()].map(
        (path) => `CONFLICT (content): Merge conflict in ${path}`,
      ),
      what,
    ].join('\n');
  }
  private pick(oid: string, ontoTree: Tree) {
    const commit = this.store.get(oid);
    const base = commit.parents[0] ? this.store.get(commit.parents[0]).tree : {};
    return mergeTrees(base, ontoTree, commit.tree, {
      ours: 'HEAD',
      theirs: `${short(oid)} (${subject(commit.message)})`,
    });
  }

  private checkoutTree(target: Tree) {
    const head = this.headTree();
    const dirty = this.status().filter((file) => file.index !== '?');
    const blocked = dirty.filter((file) => head[file.path] !== target[file.path]);
    if (blocked.length)
      fail(
        `error: Your local changes to the following files would be overwritten by checkout:\n${blocked
          .map((file) => `\t${file.path}`)
          .join('\n')}\nPlease commit your changes or stash them before you switch branches.`,
      );
    const index = { ...target };
    const worktree = { ...target, ...this.untracked() };
    for (const file of dirty) {
      if (this.index[file.path] === undefined) delete index[file.path];
      else index[file.path] = this.index[file.path];
      if (this.worktree[file.path] === undefined) delete worktree[file.path];
      else worktree[file.path] = this.worktree[file.path];
    }
    this.index = index;
    this.worktree = worktree;
  }

  private switchTo(branch: string) {
    const oid =
      this.refs.get(`refs/heads/${branch}`) ??
      fail(`fatal: invalid reference: ${branch}`, 'invalid_ref');
    this.checkoutTree(this.store.get(oid).tree);
    this.head = { branch };
    this.recent = [branch, ...this.recent.filter((name) => name !== branch)].slice(0, 20);
    return `Switched to branch '${branch}'`;
  }

  /** First-parent commits from `tip` back to (not including) `base`'s history, oldest first. */
  private firstParentLine(tip: string, base: string): string[] {
    const outside = new Set(this.store.only(tip, base));
    const line: string[] = [];
    for (let oid: string | undefined = tip; oid && outside.has(oid); ) {
      line.push(oid);
      oid = this.store.get(oid).parents[0];
    }
    return line.reverse();
  }

  private continueRebase(op: Extract<Operation, { kind: 'rebase' }>): string {
    while (op.todo.length) {
      const oid = op.todo.shift()!;
      op.stopped = oid;
      const commit = this.store.get(oid);
      const result = this.pick(oid, this.headTree());
      const conflict = this.applyMerge(
        result,
        `error: could not apply ${short(oid)}... ${subject(commit.message)}`,
      );
      if (conflict) fail(conflict);
      // Commits whose changes are already present are dropped, as Git does;
      // merges are always kept.
      if (commit.parents.length > 1 || !sameTree(result.tree, this.headTree()))
        this.commit(result.tree, commit.message, [this.headOid()!, ...commit.parents.slice(1)], {
          name: commit.author,
          email: commit.email,
        });
    }
    this.refs.set(`refs/heads/${op.branch}`, this.headOid()!);
    this.head = { branch: op.branch };
    this.operation = null;
    return `Successfully rebased and updated refs/heads/${op.branch}.`;
  }

  // ----- remote ------------------------------------------------------------

  fetch() {
    if (!this.remote) fail("fatal: 'origin' does not appear to be a git repository");
    for (const name of [...this.refs.keys()])
      if (name.startsWith('refs/remotes/origin/') && !name.includes('/pull/')) {
        const branch = name.slice('refs/remotes/origin/'.length);
        if (!this.remote!.refs.has(branch)) this.refs.delete(name);
      }
    for (const [branch, oid] of this.remote!.refs)
      this.refs.set(`refs/remotes/origin/${branch}`, oid);
    return '';
  }

  private push(value: string, tags: string[] = []) {
    const branch = this.branch() ?? fail('fatal: You are not currently on a branch.');
    const upstream = this.upstreams.get(branch);
    if (!upstream && value !== 'origin') fail('Select a configured remote.', 'invalid_request');
    if (!this.remote) fail("fatal: 'origin' does not appear to be a git repository");
    const target = upstream ? upstream.slice('origin/'.length) : branch;
    const oids = tags.map(
      (tag) => this.refs.get(`refs/tags/${tag}`) ?? fail('Choose an existing tag.', 'invalid_ref'),
    );
    const tip = this.headOid()!;
    const current = this.remote!.refs.get(target);
    if (current && !this.store.isAncestor(current, tip))
      fail(
        `To ${this.remote!.url}\n ! [rejected]        ${branch} -> ${target} (fetch first)\nerror: failed to push some refs. Pull first to include the remote changes.`,
      );
    this.remote!.refs.set(target, tip);
    this.refs.set(`refs/remotes/origin/${target}`, tip);
    if (!upstream) this.upstreams.set(branch, `origin/${target}`);
    // Tags made in the app follow the branch, like GitHub Desktop.
    const remoteTags = (this.remote!.tags ??= new Map());
    tags.forEach((tag, i) => remoteTags.set(tag, oids[i]!));
    return '';
  }

  /**
   * Like Git, a merge or pull may run with uncommitted changes as long as none
   * of them touch a file the merge changes; those carry over untouched.
   */
  private mergeRef(name: string, label: string) {
    const other = this.resolve(name);
    const head = this.headOid() ?? fail('fatal: You have no commits yet.');
    if (this.store.isAncestor(other, head)) return 'Already up to date.';
    const ours = this.headTree();
    const fastForward = this.store.isAncestor(head, other);
    const base = this.store.mergeBase(head, other);
    const result = fastForward
      ? null
      : mergeTrees(base ? this.store.get(base).tree : {}, ours, this.store.get(other).tree, {
          ours: 'HEAD',
          theirs: label,
        });
    const incoming = result ? result.tree : this.store.get(other).tree;
    const touched = new Set(
      [...Object.keys(incoming), ...Object.keys(ours), ...(result?.conflicts.keys() ?? [])].filter(
        (path) => incoming[path] !== ours[path] || result?.conflicts.has(path),
      ),
    );
    const blocked = this.status().filter((file) => touched.has(file.path));
    if (blocked.length)
      fail(
        `error: Your local changes to the following files would be overwritten by merge:\n${blocked
          .map((file) => `\t${file.path}`)
          .join('\n')}\nPlease commit your changes or stash them before you merge.\nAborting`,
      );
    // Uncommitted changes (untracked files included), to put back afterwards.
    const changed = (tree: Tree) =>
      [...new Set([...Object.keys(tree), ...Object.keys(ours)])]
        .filter((path) => tree[path] !== ours[path])
        .map((path) => [path, tree[path]] as const);
    const local = { index: changed(this.index), worktree: changed(this.worktree) };
    const restore = () => {
      for (const [path, text] of local.index)
        if (text === undefined) delete this.index[path];
        else this.index[path] = text;
      for (const [path, text] of local.worktree)
        if (text === undefined) delete this.worktree[path];
        else this.worktree[path] = text;
    };

    if (!result) {
      this.setHead(other);
      this.reset(incoming, {});
      restore();
      return `Fast-forward to ${short(other)}`;
    }
    const conflict = this.applyMerge(
      result,
      'Automatic merge failed; fix conflicts and then commit the result.',
    );
    restore();
    if (conflict) {
      this.operation = { kind: 'merge', other, label };
      fail(conflict);
    }
    this.commit(result.tree, `Merge branch '${label}'`, [head, other]);
    return 'Merge made by the sandbox.';
  }

  /** Like `git merge --squash` and a commit: one ordinary commit, no merge parent. */
  private squashRef(name: string, label: string) {
    const other = this.resolve(name);
    const head = this.headOid() ?? fail('fatal: You have no commits yet.');
    if (this.status().length)
      fail('Commit or stash your changes before squashing a branch.', 'invalid_request');
    if (this.store.isAncestor(other, head))
      fail('This branch has nothing to squash into the current one.', 'invalid_request');
    const base = this.store.mergeBase(head, other);
    const result = mergeTrees(
      base ? this.store.get(base).tree : {},
      this.headTree(),
      this.store.get(other).tree,
      { ours: 'HEAD', theirs: label },
    );
    const conflict = this.applyMerge(
      result,
      'Squash commit -- not updating HEAD\nAutomatic merge failed; fix conflicts and then commit the result.',
    );
    if (conflict)
      fail(`${conflict} Resolve the conflicted files, then commit them to finish the squash.`);
    this.commit(result.tree, `Squashed commit of '${label}'`, [head]);
    return '';
  }

  checkoutPr(number: number, head: string) {
    if (this.status().length || this.operation)
      fail('Commit or stash changes before checking out a PR.', 'dirty_worktree');
    this.refs.set(`refs/remotes/origin/pull/${number}`, head);
    const branch = `pr/${number}`;
    if (!this.refs.has(`refs/heads/${branch}`)) this.refs.set(`refs/heads/${branch}`, head);
    this.switchTo(branch);
  }

  // ----- mutations ---------------------------------------------------------

  /** Run a mutation, remembering how to undo it like the backend's journal. */
  mutate(request: Mutation): string {
    if (request.action === 'undo') return this.undo(request.value ?? '');
    const value = request.value ?? '';
    const label = UNDO_LABELS[request.action]?.(value);
    // Commits picked onto another branch move that one, which becomes current.
    const target = this.cherryPickTarget(request);
    const branch = target ?? this.branch();
    // A branch made for the pick began at its base.
    const before = target
      ? (this.refs.get(`refs/heads/${target}`) ?? request.base)
      : this.headOid();
    const branches = (
      request.action === 'branch_delete'
        ? [{ name: value, oid: this.refs.get(`refs/heads/${value}`) ?? '' }]
        : request.action === 'branches_delete'
          ? (request.branches ?? [])
          : []
    ).filter((item) => item.oid);
    const tag = request.action === 'tag_delete' ? this.refs.get(`refs/tags/${value}`) : undefined;
    const message = this.tagMessages.get(value);
    const output = this.mutateOnce(request);
    const id = String(++undoIds);
    if (label && branch && before) {
      const after = this.headOid();
      this.undoEntry =
        !this.operation && this.branch() === branch && after && after !== before
          ? {
              id,
              label,
              kind: 'head',
              branch,
              before,
              after,
              soft: ['reset_to', 'commit_fixup'].includes(request.action),
              pulled: request.action.startsWith('pull'),
            }
          : null;
    } else if (branches.length)
      this.undoEntry = {
        id,
        label:
          branches.length === 1
            ? `deletion of branch ${branches[0].name}`
            : `deletion of ${branches.length} branches`,
        kind: 'branches',
        branches,
      };
    else if (tag)
      this.undoEntry = {
        id,
        label: `deletion of tag ${value}`,
        kind: 'tag',
        name: value,
        oid: tag,
        message,
      };
    return output;
  }

  private undoApplies(entry: UndoEntry) {
    if (entry.kind === 'head')
      return (
        this.branch() === entry.branch &&
        this.refs.get(`refs/heads/${entry.branch}`) === entry.after
      );
    if (entry.kind === 'branches')
      return entry.branches.every(({ name }) => !this.refs.has(`refs/heads/${name}`));
    return !this.refs.has(`refs/tags/${entry.name}`);
  }
  private undoSnapshot(): Snapshot['undo'] {
    const entry = this.undoEntry;
    if (!entry || !this.undoApplies(entry)) return null;
    return {
      id: entry.id,
      label: entry.label,
      detail:
        entry.kind === 'head'
          ? `Moves ${entry.branch} back to ${short(entry.before)}. Your working changes are kept.`
          : entry.kind === 'branches'
            ? `Recreates ${entry.branches.map((item) => item.name).join(', ')}${entry.branches.length === 1 ? ` at ${short(entry.branches[0].oid)}` : ''}.`
            : `Recreates the local tag ${entry.name}.`,
    };
  }
  private undo(id: string): string {
    const entry = this.undoEntry;
    if (!entry || entry.id !== id)
      return fail('There is nothing to undo. Refresh and try again.', 'stale_request');
    if (this.operation)
      fail('Finish or abort the current Git operation first.', 'operation_in_progress');
    if (!this.undoApplies(entry))
      fail('The repository changed since then, so this can no longer be undone.', 'stale_request');
    if (entry.kind === 'head') {
      const forward = this.store.isAncestor(entry.after, entry.before);
      const pushed = [...this.refs].some(
        ([name, oid]) =>
          name.startsWith('refs/remotes/') && this.store.isAncestor(entry.after, oid),
      );
      if (!entry.pulled && !forward && pushed)
        fail(
          'This has already been pushed. Revert it instead, so everyone keeps the same history.',
          'already_pushed',
        );
      // --soft keeps the index; otherwise --keep carries local changes along.
      if (!entry.soft) this.checkoutTree(this.store.get(entry.before).tree);
      this.setHead(entry.before);
    } else if (entry.kind === 'branches')
      for (const { name, oid } of entry.branches) this.refs.set(`refs/heads/${name}`, oid);
    else {
      this.refs.set(`refs/tags/${entry.name}`, entry.oid);
      if (entry.message) this.tagMessages.set(entry.name, entry.message);
    }
    this.undoEntry = null;
    return '';
  }

  // ----- bisect ------------------------------------------------------------

  /** Commits that could still be the first bad one. */
  private bisectCandidates(): Set<string> {
    const state = this.bisectState;
    if (!state || !state.good.length) return new Set();
    const candidates = this.store.ancestors(state.bad);
    for (const good of state.good)
      for (const oid of this.store.ancestors(good)) candidates.delete(oid);
    return candidates;
  }
  private bisectSnapshot(): Snapshot['bisect'] {
    const state = this.bisectState;
    if (!state) return null;
    const candidates = this.bisectCandidates();
    return {
      bad: state.bad,
      good: [...state.good],
      skipped: [...state.skipped],
      remaining: candidates.size,
      firstBad: candidates.size === 1 ? state.bad : null,
      current: this.headOid(),
    };
  }
  /** Check out the candidate that best halves the rest, like git bisect. */
  private bisectNext(): string {
    const state = this.bisectState!;
    const candidates = this.bisectCandidates();
    if (candidates.size <= 1)
      return `${state.bad} is the first bad commit\n${subject(this.store.get(state.bad).message)}`;
    let best: string | null = null;
    let score = Infinity;
    for (const oid of candidates) {
      if (state.skipped.includes(oid) || oid === state.bad) continue;
      const below = [...this.store.ancestors(oid)].filter((item) => candidates.has(item)).length;
      const distance = Math.abs(below - candidates.size / 2);
      if (distance < score) [best, score] = [oid, distance];
    }
    if (!best) return 'There are only skipped commits left to test.';
    this.checkoutTree(this.store.get(best).tree);
    this.head = { detached: best };
    const left = candidates.size - 1;
    return `Bisecting: ${left} revisions left to test after this (roughly ${Math.max(0, Math.ceil(Math.log2(left + 1)) - 1)} steps)`;
  }
  private bisect(request: Mutation): string {
    const value = request.value ?? '';
    if (request.action === 'bisect_start') {
      if (this.bisectState) fail('A bisect is already in progress.', 'invalid_request');
      if (this.status().some((file) => file.index !== '?'))
        fail('Commit or stash your changes before bisecting.', 'invalid_request');
      const bad =
        request.base ??
        this.headOid() ??
        fail('This repository has no commits.', 'invalid_request');
      for (const oid of [value, bad])
        if (!/^[0-9a-f]{40}$/.test(oid) || !this.store.commits.has(oid))
          fail('Expected a full commit object ID', 'invalid_oid');
      if (value === bad || !this.store.isAncestor(value, bad))
        fail(
          'Choose a good commit that is older than the bad one, on the same history.',
          'invalid_request',
        );
      this.bisectState = {
        bad,
        good: [value],
        skipped: [],
        branch: this.branch(),
        orig: this.headOid()!,
      };
      return this.bisectNext();
    }
    const state = this.bisectState ?? fail('No bisect is in progress.', 'invalid_request');
    const current = this.headOid()!;
    switch (request.action) {
      case 'bisect_good':
        state.good.push(current);
        return this.bisectNext();
      case 'bisect_bad':
        state.bad = current;
        return this.bisectNext();
      case 'bisect_skip':
        state.skipped.push(current);
        return this.bisectNext();
      case 'bisect_reset': {
        const target = state.branch ? this.refs.get(`refs/heads/${state.branch}`)! : state.orig;
        this.checkoutTree(this.store.get(target).tree);
        this.head = state.branch ? { branch: state.branch } : { detached: target };
        this.bisectState = null;
        return '';
      }
    }
    return fail('Unsupported Git operation', 'invalid_request');
  }

  // ----- patches -----------------------------------------------------------

  /** A commit as `git format-patch -1 --stdout` writes it. */
  formatPatch(oid: string): string {
    if (!/^[0-9a-f]{40}$/.test(oid) || !this.store.commits.has(oid))
      fail('Expected a full commit object ID', 'invalid_oid');
    const commit = this.store.get(oid);
    if (commit.parents.length > 1)
      fail('Merge commits cannot be exported as a patch.', 'invalid_request');
    const base = commit.parents[0] ? this.store.get(commit.parents[0]).tree : {};
    const paths = [...new Set([...Object.keys(base), ...Object.keys(commit.tree)])].sort();
    const diff = paths
      .map((path) => patch(path, base[path] ?? null, commit.tree[path] ?? null))
      .join('');
    const [first, ...body] = commit.message.split('\n');
    const description = body.join('\n').trim();
    return [
      `From ${oid} Mon Sep 17 00:00:00 2001`,
      `From: ${commit.author} <${commit.email}>`,
      `Date: ${new Date(commit.date).toUTCString()}`,
      `Subject: [PATCH] ${first}`,
      '',
      ...(description ? [description, ''] : []),
      '---',
      diff,
    ].join('\n');
  }
  /** Apply a patch to the working files, all or nothing, like `git apply`. */
  private applyPatch(text: string): string {
    if (text.length > 5 * 1024 * 1024) fail('Patches are limited to 5 MB.', 'too_large');
    if (!/(^|\n)diff --git /.test(text))
      fail('Paste a patch made by Git: it should contain diff --git lines.', 'invalid_request');
    const failed = (why: string): never =>
      fail(
        `The patch does not apply to your files, so nothing was changed. ${why}`,
        'patch_failed',
      );
    const results = new Map<string, string | null>();
    for (const section of text
      .split(/^(?=diff --git )/m)
      .filter((part) => part.startsWith('diff --git '))) {
      const rows = section.split('\n');
      const path =
        /^diff --git a\/(.+) b\/\1$/.exec(rows[0])?.[1] ?? failed('Unreadable file header.');
      if (path.startsWith('/') || path.split('/').some((part) => part === '..' || part === '.git'))
        failed(`${path}: outside the repository.`);
      const created = rows.includes('--- /dev/null');
      const removed = rows.includes('+++ /dev/null');
      const current = this.worktree[path];
      if (created ? current !== undefined : current === undefined)
        failed(`${path}: ${created ? 'already exists' : 'does not exist'} in the working tree.`);
      const file = lines(current ?? '');
      const out: string[] = [];
      let at = 0;
      for (let i = 0; i < rows.length; i++) {
        const header = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(rows[i]);
        if (!header) continue;
        const old: string[] = [];
        const next: string[] = [];
        let last = '';
        for (
          i++;
          i < rows.length && /^[ +\-\\]/.test(rows[i]) && !rows[i].startsWith('diff ');
          i++
        ) {
          const row = rows[i];
          if (row.startsWith('\\')) {
            // "\ No newline at end of file" applies to the line before it.
            if (last !== '+') old[old.length - 1] = old[old.length - 1]?.replace(/\n$/, '');
            if (last !== '-') next[next.length - 1] = next[next.length - 1]?.replace(/\n$/, '');
            continue;
          }
          last = row[0];
          if (row[0] !== '+') old.push(`${row.slice(1)}\n`);
          if (row[0] !== '-') next.push(`${row.slice(1)}\n`);
        }
        i--;
        const start = Math.max(0, Number(header[1]) - (old.length ? 1 : 0));
        if (start < at || old.some((line, k) => file[start + k] !== line))
          failed(`${path}: the changed lines do not match.`);
        out.push(...file.slice(at, start), ...next);
        at = start + old.length;
      }
      out.push(...file.slice(at));
      results.set(path, removed ? null : out.join(''));
    }
    for (const [path, content] of results)
      if (content === null) delete this.worktree[path];
      else this.worktree[path] = content;
    return '';
  }

  /** Pick commits in order; a conflict stops with the rest remembered, like Git's sequencer. */
  private cherryPick(oids: string[], orig = this.headOid()!): string {
    for (const [index, oid] of oids.entries()) {
      const commit = this.store.get(oid);
      const result = this.pick(oid, this.headTree());
      const conflict = this.applyMerge(
        result,
        `error: could not apply ${short(oid)}... ${subject(commit.message)}`,
      );
      if (conflict) {
        this.operation = { kind: 'cherry-pick', oid, rest: oids.slice(index + 1), orig };
        fail(conflict);
      }
      if (sameTree(result.tree, this.headTree()))
        fail('The previous cherry-pick is now empty, possibly due to conflict resolution.');
      this.commit(result.tree, commit.message, [this.headOid()!], {
        name: commit.author,
        email: commit.email,
      });
    }
    return '';
  }

  private mutateOnce(request: Mutation): string {
    const value = request.value ?? '';
    const paths = request.paths ?? [];
    const allowed = [
      'stage',
      'unstage',
      'merge_continue',
      'merge_abort',
      'mergetool',
      'operation_continue',
      'operation_abort',
      'operation_skip',
      'conflict_resolve',
      'conflict_take',
    ];
    if (this.operation && !allowed.includes(request.action))
      fail('Finish or abort the current Git operation first.', 'operation_in_progress');
    const known = (path: string) =>
      this.status().some((file) => file.path === path) ||
      fail('The selected file is no longer in the change list.', 'invalid_request');
    const head = () => this.headOid() ?? fail('fatal: You have no commits yet.');
    /** Optional start point for new branches and tags: a full, known commit ID. */
    const start = () => {
      if (request.base === undefined || request.base === null) return null;
      if (!/^[0-9a-f]{40}$/.test(request.base) || !this.store.commits.has(request.base))
        fail('Expected a full commit object ID', 'invalid_oid');
      return request.base;
    };

    if (request.action.startsWith('bisect_')) return this.bisect(request);
    if (request.action === 'patch_apply') return this.applyPatch(value);
    if (request.changes) {
      const pulling = ['pull', 'pull_ff_only'].includes(request.action);
      if (
        !(
          pulling ||
          ['checkout', 'checkout_remote', 'checkout_detached', 'branch_create'].includes(
            request.action,
          )
        ) ||
        !(request.changes === 'move' || (request.changes === 'stash' && !pulling))
      )
        fail('Choose whether to stash or move changes when switching branches.', 'invalid_request');
      if (this.status().length) {
        const base = { ...this.headTree() };
        const index = { ...this.index };
        const worktree = { ...this.worktree };
        const note = `GitKitten: changes ${pulling ? 'before pulling' : 'on'} ${this.branch()}`;
        this.mutate({ action: 'stash_save', value: note });
        let result: string;
        try {
          result = this.mutate({ ...request, changes: undefined });
        } catch (error) {
          if (!pulling) throw error;
          if (this.operation)
            fail(
              `The pull stopped on conflicts. Resolve them in Changes and continue. Your changes are safe in the stash “${note}”; apply it from Repository afterwards.`,
              'changes_stashed',
            );
          // Nothing happened, so everything goes back as it was.
          this.index = index;
          this.worktree = worktree;
          this.stashes.shift();
          throw error;
        }
        if (request.changes === 'move') {
          const target = { ...this.headTree() };
          const merged = mergeTrees(base, target, worktree, {
            ours: 'HEAD',
            theirs: 'Local changes',
          });
          this.conflicts = merged.conflicts;
          this.worktree = merged.worktree;
          for (const path of new Set([...Object.keys(base), ...Object.keys(index)])) {
            // Unstaged changes stay unstaged; staged ones come back staged.
            if (index[path] === base[path] || merged.conflicts.has(path)) continue;
            const staged = merge3(base[path] ?? null, target[path] ?? null, index[path] ?? null, {
              ours: '',
              theirs: '',
            });
            if (staged.conflict) continue;
            if (staged.text === null) delete this.index[path];
            else this.index[path] = staged.text;
          }
          if (this.conflicts.size)
            fail(
              pulling
                ? `Pulled, but some of your changes conflict with the new commits. Resolve the marked files in Changes. Your changes are safe in the stash “${note}” until you drop it.`
                : 'Switched branches, but your changes need attention. A recovery copy remains in the stash. Resolve conflicts in Changes.',
              'changes_conflict',
            );
          this.stashes.shift();
        }
        return result;
      }
    }

    switch (request.action) {
      case 'discard_file': {
        paths.forEach(known);
        if (paths.some((path) => this.conflicts.has(path)))
          fail('Resolve conflicts explicitly.', 'invalid_request');
        for (const path of paths) {
          const original = this.headTree()[path];
          if (original === undefined) {
            delete this.index[path];
            delete this.worktree[path];
          } else {
            this.index[path] = original;
            this.worktree[path] = original;
          }
        }
        return '';
      }
      case 'ignore_file':
      case 'ignore_folder':
      case 'ignore_extension': {
        paths.forEach(known);
        for (const path of paths) {
          const escape = (text: string) => text.replace(/[\\*?\[\]!# ]/g, '\\$&');
          const pattern =
            request.action === 'ignore_file'
              ? `/${escape(path)}`
              : request.action === 'ignore_folder'
                ? `/${escape(path.slice(0, path.lastIndexOf('/')))}/`
                : `*.${escape(path.split('.').pop()!)}`;
          const content = this.worktree['.gitignore'] ?? '';
          if (!content.split('\n').includes(pattern))
            this.worktree['.gitignore'] =
              content + (content && !content.endsWith('\n') ? '\n' : '') + pattern + '\n';
        }
        return '';
      }
      case 'stage':
        if (!paths.length) fail('Select at least one file.', 'invalid_request');
        for (const path of paths) {
          known(path);
          if (this.worktree[path] === undefined) delete this.index[path];
          else this.index[path] = this.worktree[path];
          this.conflicts.delete(path);
        }
        return '';
      case 'unstage':
        for (const path of paths) {
          known(path);
          const original = this.headTree()[path];
          if (original === undefined) delete this.index[path];
          else this.index[path] = original;
        }
        return '';
      case 'discard':
        for (const path of paths) {
          if (this.index[path] === undefined)
            fail('Only tracked changes can be discarded.', 'invalid_request');
          this.worktree[path] = this.index[path];
        }
        return '';
      case 'commit': {
        if (!value.trim()) fail('A commit message is required.', 'invalid_request');
        if (this.conflicts.size) fail('Resolve all conflicts before committing.', 'conflicts');
        if (sameTree(this.index, this.headTree())) fail('nothing to commit, working tree clean');
        const parents = this.headOid() ? [this.headOid()!] : [];
        this.commit(this.index, value, parents);
        return '';
      }
      case 'commit_selected': {
        // Amending may change only the message, so it needs no files.
        if (!value.trim() || (!paths.length && !request.amend))
          fail('Enter a summary and select at least one file.', 'invalid_request');
        if (request.amend) this.checkRewritable(request.base ?? '', 'amended');
        const tree = this.selectedTree(request);
        const parents = request.amend
          ? this.store.get(this.headOid()!).parents
          : this.headOid()
            ? [this.headOid()!]
            : [];
        // Like `git commit --signoff`: once, after the other trailers.
        const trailer = `Signed-off-by: ${this.user.name} <${this.user.email}>`;
        const message =
          request.signOff && !value.split('\n').includes(trailer)
            ? `${value.trimEnd()}${/\n[\w-]+: .+$/.test(value.trimEnd()) ? '\n' : '\n\n'}${trailer}`
            : value;
        this.commit(tree, message, parents);
        this.stageSelected(paths, tree);
        return '';
      }
      case 'branch_create': {
        if (!value || value.startsWith('-') || /[\s~^:?*[\\]|\.\./.test(value))
          fail(`fatal: '${value}' is not a valid branch name`, 'invalid_ref');
        if (this.refs.has(`refs/heads/${value}`))
          fail(`fatal: a branch named '${value}' already exists`);
        const from = start() ?? head();
        if (from !== this.headOid()) this.checkoutTree(this.store.get(from).tree);
        this.refs.set(`refs/heads/${value}`, from);
        this.head = { branch: value };
        return '';
      }
      case 'checkout':
        return this.switchTo(value.replace(/^refs\/heads\//, ''));
      case 'worktree_add': {
        // Linked worktrees all belong to the main one, like Git's worktree list.
        if (this.mainWorktree) return this.mainWorktree.mutate(request);
        const branch = request.target ?? '';
        if (!value.startsWith('/')) fail('Choose a folder for the worktree.', 'invalid_path');
        if (value === this.root || this.worktrees.some((item) => item.path === value))
          fail('Choose an empty folder for the worktree.', 'invalid_path');
        if (!/^[\w./-]+$/.test(branch) || branch.startsWith('-'))
          fail(`fatal: '${branch}' is not a valid branch name`, 'invalid_ref');
        if (branch === this.branch() || this.worktrees.some((item) => item.branch === branch))
          fail(`fatal: '${branch}' is already used by worktree`);
        if (!this.refs.has(`refs/heads/${branch}`))
          this.refs.set(`refs/heads/${branch}`, start() ?? head());
        this.worktrees.push({ path: value, branch });
        return `Preparing worktree (checking out '${branch}')`;
      }
      case 'worktree_remove': {
        if (this.mainWorktree && value !== this.root) return this.mainWorktree.mutate(request);
        if (value === this.root)
          fail('The main worktree and the one open here cannot be removed.', 'invalid_request');
        const before = this.worktrees.length;
        this.worktrees = this.worktrees.filter((item) => item.path !== value);
        if (this.worktrees.length === before)
          fail('That worktree no longer exists.', 'invalid_request');
        return '';
      }
      case 'submodule_add': {
        const path = request.target ?? '';
        if (
          !path ||
          path.startsWith('-') ||
          /[\\\\:\x00-\x1f]/.test(path) ||
          path.split('/').some((part) => !part || ['.', '..', '.git'].includes(part.toLowerCase()))
        )
          fail('Choose a new submodule folder inside this repository.', 'invalid_path');
        if (this.submodules.some((item) => item.path === path) || this.worktree[path] !== undefined)
          fail('Choose a new submodule folder.', 'invalid_path');
        const remote = this.resolveRemote(value) ?? fail('Repository not found in the sandbox.');
        const oid = remote.refs.get(remote.defaultBranch ?? 'main')!;
        this.submodules.push({ path, oid, state: 'ready' });
        this.worktree['.gitmodules'] =
          (this.worktree['.gitmodules'] ?? '') +
          `[submodule "${path}"]\n\tpath = ${path}\n\turl = ${value}\n`;
        this.worktree[path] = `Subproject commit ${oid}\n`;
        this.index['.gitmodules'] = this.worktree['.gitmodules'];
        this.index[path] = this.worktree[path];
        return '';
      }
      case 'submodule_remove': {
        if (!this.submodules.some((item) => item.path === value))
          fail('Choose a submodule this repository lists.', 'invalid_path');
        this.submodules = this.submodules.filter((item) => item.path !== value);
        this.worktree['.gitmodules'] = (this.worktree['.gitmodules'] ?? '').replace(
          new RegExp(
            `\\[submodule "${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\]\\n\\tpath = [^\\n]*\\n\\turl = [^\\n]*\\n`,
          ),
          '',
        );
        this.index['.gitmodules'] = this.worktree['.gitmodules'];
        delete this.worktree[value];
        delete this.index[value];
        return '';
      }
      case 'submodule_update':
        if (value && !this.submodules.some((item) => item.path === value))
          fail('Choose a submodule this repository lists.', 'invalid_path');
        this.submodules.forEach((item) => {
          if (!value || item.path === value) item.state = 'ready';
        });
        return '';
      case 'lfs_install':
        return 'Git LFS initialized.';
      case 'lfs_track':
      case 'lfs_untrack': {
        if (
          !value ||
          value.startsWith('-') ||
          /[\\:\x00-\x1f\x7f]/.test(value) ||
          value.length > 1000 ||
          value.startsWith('/') ||
          value.split('/').some((part) => ['..', '.git'].includes(part.toLowerCase()))
        )
          fail('Enter a file pattern such as *.psd.', 'invalid_request');
        if (request.action === 'lfs_track') this.lfsPatterns.add(value);
        else this.lfsPatterns.delete(value);
        const other = (this.worktree['.gitattributes'] ?? '')
          .split('\n')
          .filter((line) => !line.includes('filter=lfs') && line);
        this.worktree['.gitattributes'] =
          [
            ...other,
            ...[...this.lfsPatterns].map(
              (pattern) => `${pattern} filter=lfs diff=lfs merge=lfs -text`,
            ),
          ].join('\n') + '\n';
        return '';
      }
      case 'lfs_pull':
        return '';
      case 'commit_reword':
        return this.reword(value, request.target ?? '', !!request.force);
      case 'commit_fixup':
        return this.fixup(value, request);
      case 'rebase_interactive':
        return this.rewrite(request.base ?? '', request.plan ?? [], !!request.force);
      case 'push_force_lease': {
        const branch = this.branch() ?? fail('fatal: You are not currently on a branch.');
        const upstream =
          this.upstreams.get(branch) ??
          fail('Publish the branch before force pushing.', 'invalid_request');
        const target = upstream.slice('origin/'.length);
        if (this.refs.get(`refs/remotes/${upstream}`) !== request.base)
          fail(
            'The remote branch changed since you last looked. Review its new commits before force pushing.',
            'stale_request',
          );
        // The lease: the server must still have what this clone last fetched.
        if (this.remote!.refs.get(target) !== request.base)
          fail(
            `To ${this.remote!.url}
 ! [rejected]        ${branch} -> ${target} (stale info)
error: failed to push some refs`,
          );
        const tip = this.headOid()!;
        this.remote!.refs.set(target, tip);
        this.refs.set(`refs/remotes/${upstream}`, tip);
        return '';
      }
      case 'commit_undo': {
        this.checkRewritable(value, 'undone');
        // Soft reset: the index keeps the commit's changes, so they show as staged.
        this.setHead(this.store.get(value).parents[0]);
        return '';
      }
      case 'reset_to': {
        if (!/^[0-9a-f]{40}$/.test(value)) fail('Expected a full commit object ID', 'invalid_oid');
        const head = this.headOid() ?? fail('fatal: You have no commits yet.');
        if (!this.store.isAncestor(value, head))
          fail("Choose a commit from the current branch's history.", 'invalid_request');
        if (value === head) fail('This is already the latest commit.', 'invalid_request');
        const later = this.store.only(head, value);
        const pushed = [...this.refs]
          .filter(([name]) => name.startsWith('refs/remotes/'))
          .some(([, oid]) => later.some((commit) => this.store.isAncestor(commit, oid)));
        if (pushed)
          fail(
            'Some later commits have already been pushed. Revert them instead, so everyone keeps the same history.',
            'already_pushed',
          );
        // Soft reset: later commits leave the branch, their changes stay staged.
        this.setHead(value);
        return '';
      }
      case 'checkout_detached': {
        if (!/^[0-9a-f]{40}$/.test(value)) fail('Expected a full commit object ID', 'invalid_oid');
        this.checkoutTree(this.store.get(value).tree);
        this.head = { detached: value };
        return `HEAD is now at ${short(value)}`;
      }
      case 'checkout_remote': {
        if (!value.startsWith('refs/remotes/origin/') || !this.refs.has(value))
          fail('Choose an existing remote branch.', 'invalid_ref');
        const branch = value.slice('refs/remotes/origin/'.length);
        if (!this.refs.has(`refs/heads/${branch}`))
          this.refs.set(`refs/heads/${branch}`, this.refs.get(value)!);
        this.upstreams.set(branch, `origin/${branch}`);
        return this.switchTo(branch);
      }
      case 'branch_rename': {
        const from = `refs/heads/${value}`;
        const target = request.target ?? '';
        const oid = this.refs.get(from) ?? fail('Choose an existing local branch.', 'invalid_ref');
        if (!target || target.startsWith('-') || /[\s~^:?*[\\]|\.\./.test(target))
          fail(`fatal: '${target}' is not a valid branch name`, 'invalid_ref');
        if (this.refs.has(`refs/heads/${target}`))
          fail(`fatal: a branch named '${target}' already exists`);
        this.refs.delete(from);
        this.refs.set(`refs/heads/${target}`, oid);
        const upstream = this.upstreams.get(value);
        this.upstreams.delete(value);
        if (upstream) this.upstreams.set(target, upstream);
        if ('branch' in this.head && this.head.branch === value) this.head = { branch: target };
        this.recent = this.recent.map((name) => (name === value ? target : name));
        return '';
      }
      case 'branch_delete': {
        const name = `refs/heads/${value}`;
        const oid = this.refs.get(name) ?? fail(`error: branch '${value}' not found`);
        if (request.base && request.base !== oid)
          fail(`${value} has changed, so it was not deleted.`, 'stale_request');
        if (this.branch() === value)
          fail(`error: cannot delete branch '${value}' used by the current worktree`);
        if (!request.force && !this.store.isAncestor(oid, head()))
          fail(
            `error: the branch '${value}' is not fully merged.\nIf you are sure you want to delete it, use force delete.`,
          );
        this.refs.delete(name);
        this.upstreams.delete(value);
        return '';
      }
      case 'branches_delete': {
        const chosen = request.branches ?? [];
        if (!chosen.length) fail('Choose at least one branch to delete.', 'invalid_request');
        const stale = this.staleBranches().branches;
        const changed = chosen.find(
          (branch) => !stale.some((item) => item.name === branch.name && item.oid === branch.oid),
        );
        if (changed)
          fail(
            `${changed.name} changed since the list was made. Nothing was deleted; check the list again.`,
            'stale_request',
          );
        for (const { name } of chosen) {
          this.refs.delete(`refs/heads/${name}`);
          this.upstreams.delete(name);
        }
        return '';
      }
      case 'remote_branch_delete': {
        if (!value.startsWith('refs/remotes/origin/') || value.endsWith('/HEAD'))
          fail('Choose an existing remote branch.', 'invalid_ref');
        if (!this.refs.has(value)) fail('Choose an existing remote branch.', 'invalid_ref');
        if (!this.remote) fail("fatal: 'origin' does not appear to be a git repository");
        const branch = value.slice('refs/remotes/origin/'.length);
        if (request.base && this.remote!.refs.get(branch) !== request.base)
          fail(`! [rejected] ${branch} (stale info)\nerror: failed to push some refs`);
        if (!this.remote!.refs.delete(branch))
          fail(
            `error: unable to delete '${branch}': remote ref does not exist\nerror: failed to push some refs`,
          );
        this.refs.delete(value);
        return '';
      }
      case 'file_restore': {
        const source = start() ?? fail('Expected a full commit object ID', 'invalid_oid');
        const version =
          this.store.get(source).tree[value] ??
          fail('That commit has no regular file with this name.', 'invalid_path');
        if (this.worktree[value] === version)
          fail('This file is already the same as that version.', 'invalid_request');
        this.worktree[value] = version;
        return '';
      }
      case 'discard_lines': {
        const original = this.headTree()[value];
        const current = this.worktree[value];
        if (original === undefined || current === undefined)
          fail(
            `${value} cannot be discarded in parts. Discard the whole file instead.`,
            'invalid_request',
          );
        const lines = request.hunks?.find((item) => item.path === value)?.lines ?? [];
        if (!lines.length) fail('Choose lines to discard.', 'invalid_request');
        const reverted = withoutHunks(original!, current!, [], lines);
        if (reverted === null)
          fail(
            `${value} changed since you chose its lines. Review the file and try again.`,
            'stale_selection',
          );
        this.worktree[value] = reverted!;
        return '';
      }
      case 'remote_add':
      case 'remote_rename':
      case 'remote_remove': {
        const target = (request.target ?? '').trim();
        const known = (name: string) =>
          (name === 'origin' && !!this.remote) || this.otherRemotes.has(name);
        const validName = (name: string) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name);
        if (request.action !== 'remote_add' && value === 'origin')
          fail('The browser sandbox keeps origin; add, rename or remove other remotes.', 'sandbox');
        if (request.action === 'remote_add') {
          if (!validName(value)) fail(`'${value}' is not a valid remote name.`, 'invalid_ref');
          if (known(value)) fail(`A remote named ${value} already exists.`, 'invalid_request');
          if (!target || target.startsWith('-') || /\s/.test(target))
            fail("Enter the remote's URL.", 'invalid_request');
          // Publishing adds origin for a repository that has none yet.
          const server = value === 'origin' ? this.resolveRemote(target) : null;
          if (server) this.remote = server;
          else this.otherRemotes.set(value, target);
        } else if (!known(value)) {
          fail('Choose a configured remote.', 'invalid_request');
        } else if (request.action === 'remote_rename') {
          if (!validName(target)) fail(`'${target}' is not a valid remote name.`, 'invalid_ref');
          if (known(target)) fail(`A remote named ${target} already exists.`, 'invalid_request');
          this.otherRemotes.set(target, this.otherRemotes.get(value)!);
          this.otherRemotes.delete(value);
        } else {
          this.otherRemotes.delete(value);
        }
        return '';
      }
      case 'tag_push':
      case 'tag_remote_delete': {
        if (!this.remote || request.target !== 'origin')
          fail('Select a configured remote.', 'invalid_request');
        const tags = (this.remote!.tags ??= new Map());
        if (request.action === 'tag_push') {
          const oid =
            this.refs.get(`refs/tags/${value}`) ?? fail('Choose an existing tag.', 'invalid_ref');
          tags.set(value, oid);
        } else if (!tags.delete(value)) {
          fail(`error: unable to delete '${value}': remote ref does not exist`);
        }
        return '';
      }
      case 'tag_create': {
        if (this.refs.has(`refs/tags/${value}`)) fail(`fatal: tag '${value}' already exists`);
        this.refs.set(`refs/tags/${value}`, start() ?? head());
        // A message makes an annotated tag.
        const message = request.target?.trim();
        if (message) this.tagMessages.set(value, message);
        return '';
      }
      case 'tag_delete':
        if (!this.refs.delete(`refs/tags/${value}`)) fail(`error: tag '${value}' not found.`);
        this.tagMessages.delete(value);
        return '';
      case 'fetch':
        return this.fetch();
      case 'pull':
      case 'pull_ff_only': {
        const branch = this.branch() ?? fail('You are not currently on a branch.');
        const upstream =
          this.upstreams.get(branch) ??
          fail('There is no tracking information for the current branch.');
        this.fetch();
        // Like GitHub Desktop: fast-forward when possible, otherwise merge.
        if (request.action === 'pull') return this.mergeRef(`refs/remotes/${upstream}`, upstream);
        const other = this.resolve(`refs/remotes/${upstream}`);
        if (this.store.isAncestor(other, head())) return 'Already up to date.';
        if (!this.store.isAncestor(head(), other))
          fail(
            'fatal: Not possible to fast-forward, aborting.\nYour branch and its upstream have diverged. Merge them explicitly.',
          );
        this.checkoutTree(this.store.get(other).tree);
        this.setHead(other);
        return '';
      }
      case 'push':
        return this.push(value, request.tags);
      case 'merge':
        return this.mergeRef(value, value.replace(/^refs\/(heads|remotes|tags)\//, ''));
      case 'merge_squash':
        return this.squashRef(value, value.replace(/^refs\/(heads|remotes|tags)\//, ''));
      case 'merge_continue':
      case 'merge_abort':
        if (this.operation?.kind !== 'merge') fail('No merge is in progress.', 'invalid_request');
        return this.mutate({
          action: request.action === 'merge_abort' ? 'operation_abort' : 'operation_continue',
        });
      case 'mergetool':
        return fail(
          'External merge tools are not available in the browser sandbox. Use the conflict editor.',
          'invalid_request',
        );
      case 'cherry_pick':
      case 'cherry_pick_many': {
        const oids = request.action === 'cherry_pick' ? [value] : (request.oids ?? []);
        if (!oids.length || oids.length > 100)
          fail('Choose between 1 and 100 commits to cherry-pick.', 'invalid_request');
        if (new Set(oids).size !== oids.length)
          fail('Each commit can be picked once.', 'invalid_request');
        for (const oid of oids) {
          if (!/^[0-9a-f]{40}$/.test(oid) || !this.store.commits.has(oid))
            fail('Expected a full commit object ID', 'invalid_oid');
          if (this.store.get(oid).parents.length !== 1)
            fail('Merge and root commits cannot be cherry-picked in GitKitten.', 'invalid_request');
        }
        this.requireClean('cherry-pick');
        const target = this.cherryPickTarget(request);
        // With a base, the branch is new: it is created there, as branch_create does.
        if (target && request.base)
          this.mutateOnce({ action: 'branch_create', value: target, base: request.base });
        else if (target) {
          if (!this.refs.has(`refs/heads/${target}`))
            fail('Choose an existing local branch to cherry-pick to.', 'invalid_ref');
          this.switchTo(target);
        }
        head();
        return this.cherryPick(oids);
      }
      case 'revert': {
        if (!/^[0-9a-f]{40}$/.test(value)) fail('Expected a full commit object ID', 'invalid_oid');
        const commit = this.store.get(value);
        if (commit.parents.length > 1)
          fail('Merge commits cannot be reverted in GitKitten.', 'invalid_request');
        this.requireClean('revert');
        const parent = commit.parents[0] ? this.store.get(commit.parents[0]).tree : {};
        // A revert merges the parent's version against the commit's own.
        const result = mergeTrees(commit.tree, this.headTree(), parent, {
          ours: 'HEAD',
          theirs: `parent of ${short(value)} (${subject(commit.message)})`,
        });
        const conflict = this.applyMerge(
          result,
          `error: could not revert ${short(value)}... ${subject(commit.message)}`,
        );
        if (conflict) {
          this.operation = { kind: 'revert', oid: value };
          fail(conflict);
        }
        if (sameTree(result.tree, this.headTree())) fail('nothing to commit, working tree clean');
        this.commit(result.tree, revertMessage(commit), [head()]);
        return '';
      }
      case 'rebase': {
        const branch =
          this.branch() ?? fail('Check out a branch before rebasing.', 'invalid_request');
        const onto = this.resolve(value);
        const tip = head();
        if (this.store.isAncestor(onto, tip)) return 'Current branch is up to date.';
        this.requireClean('rebase');
        // The branch's own line, oldest first; merges are recreated with the
        // same merged-in parents, like `git rebase --rebase-merges`.
        const todo = this.firstParentLine(tip, onto);
        this.operation = { kind: 'rebase', branch, orig: tip, todo, stopped: '' };
        const keep = this.untracked();
        this.head = { detached: onto };
        this.reset(this.store.get(onto).tree, keep);
        return this.continueRebase(this.operation);
      }
      case 'operation_continue':
      case 'operation_abort':
      case 'operation_skip': {
        const op = this.operation ?? fail('No Git operation is in progress.', 'invalid_request');
        const step = request.action.slice('operation_'.length);
        if (step === 'abort') {
          const keep = this.untracked();
          if (op.kind === 'rebase') {
            this.refs.set(`refs/heads/${op.branch}`, op.orig);
            this.head = { branch: op.branch };
          }
          // Aborting a sequence of picks returns to where it started.
          if (op.kind === 'cherry-pick' && op.orig) this.setHead(op.orig);
          this.operation = null;
          this.reset(this.headTree(), keep);
          return '';
        }
        if (op.kind === 'merge' && step === 'skip')
          fail(
            'GitKitten cannot do that for this operation. Finish it in your terminal.',
            'invalid_request',
          );
        if (step === 'skip') {
          this.reset(this.headTree());
          if (op.kind === 'rebase') return this.continueRebase(op);
          this.operation = null;
          if (op.kind === 'cherry-pick' && op.rest?.length)
            return this.cherryPick(op.rest, op.orig);
          return '';
        }
        if (this.conflicts.size)
          fail('error: Committing is not possible because you have unmerged files.');
        if (op.kind === 'merge') {
          this.commit(this.index, `Merge branch '${op.label}'`, [head(), op.other]);
          this.operation = null;
          return '';
        }
        if (op.kind === 'revert') {
          if (sameTree(this.index, this.headTree()))
            fail('The revert is now empty. Skip it to continue.');
          this.commit(this.index, revertMessage(this.store.get(op.oid)), [head()]);
          this.operation = null;
          return '';
        }
        const original = this.store.get(op.kind === 'rebase' ? op.stopped : op.oid);
        if (!sameTree(this.index, this.headTree()))
          this.commit(this.index, original.message, [head()], {
            name: original.author,
            email: original.email,
          });
        else if (op.kind === 'cherry-pick')
          fail('The previous cherry-pick is now empty. Skip it to continue.');
        if (op.kind === 'rebase') return this.continueRebase(op);
        this.operation = null;
        if (op.kind === 'cherry-pick' && op.rest?.length) return this.cherryPick(op.rest, op.orig);
        return '';
      }
      case 'conflict_resolve':
      case 'conflict_take': {
        const [file] = paths;
        if (paths.length !== 1) fail('Choose one conflicted file.', 'invalid_request');
        const stages =
          this.conflicts.get(file) ?? fail(`${file} is no longer conflicted.`, 'not_conflicted');
        if (request.action === 'conflict_resolve') {
          if (
            (this.worktree[file] ?? '') !==
            (request.expected ?? fail('The loaded file contents are required.', 'invalid_request'))
          )
            fail(
              `${file} changed on disk since it was opened. Reopen it and try again.`,
              'stale_conflict',
            );
          this.worktree[file] = value;
          this.index[file] = value;
        } else {
          if (value !== 'ours' && value !== 'theirs')
            fail('Choose the current or incoming version.', 'invalid_request');
          const content = stages![value as 'ours' | 'theirs'];
          if (content === null) {
            delete this.worktree[file];
            delete this.index[file];
          } else {
            this.worktree[file] = content;
            this.index[file] = content;
          }
        }
        this.conflicts.delete(file);
        return '';
      }
      case 'stash_save': {
        const changes = this.status();
        if (!changes.length) fail('No local changes to save');
        for (const path of paths)
          if (!changes.some((file) => file.path === path))
            fail('The selected file is no longer in the change list.', 'invalid_request');
        const branch = this.branch() ?? '(no branch)';
        const head = this.headTree();
        // With paths, only those files are stashed and reset; the rest stay.
        const chosen = (tree: Tree) =>
          paths.length
            ? Object.fromEntries(
                [...new Set([...Object.keys(head), ...Object.keys(tree)])]
                  .map((path) => [path, paths.includes(path) ? tree[path] : head[path]])
                  .filter((entry): entry is [string, string] => entry[1] !== undefined),
              )
            : { ...tree };
        this.stashes.unshift({
          message: `On ${branch}: ${value || 'GitKitten stash'}`,
          base: { ...head },
          index: chosen(this.index),
          worktree: chosen(this.worktree),
        });
        const reset = (tree: Tree) => {
          const next = { ...tree };
          for (const path of paths.length ? paths : Object.keys({ ...tree, ...head })) {
            if (head[path] === undefined) delete next[path];
            else next[path] = head[path];
          }
          return next;
        };
        this.index = reset(this.index);
        this.worktree = reset(this.worktree);
        return '';
      }
      case 'stash_apply':
      case 'stash_pop':
      case 'stash_drop': {
        const position = this.stashes.findIndex((_, index) => `stash@{${index}}` === value);
        if (position < 0) fail('Stash no longer exists.', 'invalid_request');
        const stash = this.stashes[position];
        if (request.expected && request.expected !== this.stashDetails(value).oid)
          fail(
            'The stash list changed. Reopen the stash preview before continuing.',
            'stale_stash',
          );
        if (request.action !== 'stash_drop') {
          const head = this.headTree();
          const touched = new Set(
            [...Object.keys(stash.worktree), ...Object.keys(head)].filter(
              (path) => stash.worktree[path] !== head[path],
            ),
          );
          const dirty = this.status().filter((file) => touched.has(file.path));
          if (dirty.length)
            fail(
              `error: Your local changes to the following files would be overwritten by merge:\n${dirty
                .map((file) => `\t${file.path}`)
                .join('\n')}\nPlease commit your changes or stash them before you apply the stash.`,
            );
          for (const path of touched) {
            if (stash.worktree[path] === undefined) delete this.worktree[path];
            else this.worktree[path] = stash.worktree[path];
          }
        }
        if (request.action !== 'stash_apply') this.stashes.splice(position, 1);
        return '';
      }
      default:
        return fail('Unsupported Git operation', 'invalid_request');
    }
  }
}
