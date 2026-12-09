import { displayPath } from './paths';
export type ThemeMode = 'system' | 'light' | 'dark';
export interface Appearance {
  theme: ThemeMode;
  accentColor: string;
  /** Follows the system until it is switched on or off. */
  reducedMotion?: boolean;
  /** Text size of diffs in pixels, and whether their long lines wrap. */
  codeSize?: number;
  wrapLines?: boolean;
  /** Whether diffs show old and new side by side. */
  splitDiff?: boolean;
  /** How large the whole interface is, as a percentage; 100 when not set. */
  zoom?: number;
  /** Tighter rows and spacing. */
  density?: 'comfortable' | 'compact';
}

export interface Settings extends Appearance {
  gitExecutable: string;
  githubClientId: string;
  /** github.com, or a GitHub Enterprise Server host. */
  githubHost?: string;
  recentRepositories: string[];
  /** "Open in editor": a known editor id, or `custom` with `editorPath`. */
  editor?: string;
  editorPath?: string;
  /** Notifications as a whole, then each kind; on unless turned off. */
  notifications?: boolean;
  notifyReviews?: boolean;
  notifyChecks?: boolean;
  notifyActions?: boolean;
  /** Which results of finished actions are announced. */
  notifyActionSuccesses?: boolean;
  notifyActionFailures?: boolean;
}

export interface GitHubAccount {
  login: string;
  avatarUrl: string | null;
  id?: number;
  name?: string | null;
}

export interface Environment {
  settings: Settings;
  gitVersion: string | null;
  gitError: AppError | null;
}

export interface AppError {
  code: string;
  message: string;
}
export interface FileChange {
  path: string;
  originalPath: string | null;
  index: string;
  worktree: string;
  /** Lines added and removed; absent for binary or very large files. */
  additions?: number;
  deletions?: number;
}
export interface Reference {
  name: string;
  oid: string;
  current: boolean;
  /** When the commit it points to was made (ISO 8601), when known. */
  date?: string | null;
}
export interface Stash {
  name: string;
  message: string;
}
export interface Snapshot {
  root: string;
  branch: string;
  files: FileChange[];
  references: Reference[];
  stashes: Stash[];
  operation: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  remotes: string[];
  /** Commits no remote branch contains yet, newest first; empty without remotes. */
  unpushed: string[];
  /** The branch a remote's HEAD names (origin first), when Git knows it. */
  defaultBranch: string | null;
  /** Up to five recently checked-out local branches, newest first. */
  recentBranches: string[];
  /** Each remote's fetch URL, by remote name. */
  remoteUrls: Record<string, string>;
  /** Changed files over 50 MB that Git LFS does not store, largest first. */
  largeFiles?: { path: string; size: number }[];
  /** A `git bisect` session in progress. */
  bisect?: Bisect | null;
  /** The last operation that can be undone, while it still applies. */
  undo?: UndoInfo | null;
}
/** A bisect: which commits are marked, and how many could still be the first bad one. */
export interface Bisect {
  bad: string | null;
  good: string[];
  skipped: string[];
  remaining: number;
  /** Set once only one candidate is left. */
  firstBad: string | null;
  /** The commit checked out for testing. */
  current: string | null;
}
/** An undo the backend recorded; send `id` back with the `undo` action. */
export interface UndoInfo {
  id: string;
  label: string;
  detail: string;
}
/** A project's branch against its upstream, from a background fetch. */
export interface RemoteStatus {
  upstream: string | null;
  ahead: number;
  behind: number;
  /** Whether there are uncommitted changes, new files included. */
  dirty: boolean;
  /** Whether this check reached the remote. */
  fetched: boolean;
}
export interface MergePreflight {
  head: string;
  target: string;
  clean: boolean;
  files: string[];
  count: number;
}
export interface BranchPolicy {
  protected: boolean | null;
  rules: string[];
  rulesAvailable: boolean;
  rulesTruncated: boolean;
}
export interface Commit {
  oid: string;
  parents: string[];
  author: string;
  email: string;
  date: string;
  subject: string;
}
/** Who last changed each line of a file; uncommitted lines use the all-zero ID. */
export interface Blame {
  /** Whether the commits in the repository's `.git-blame-ignore-revs` were passed over. */
  ignoring: boolean;
  lines: { oid: string; text: string }[];
  commits: Record<
    string,
    {
      author: string;
      time: number;
      summary: string;
      /** Where the file was before the commit; null when the commit added it. */
      previous?: { oid: string; file: string } | null;
    }
  >;
}
export interface CommitDetails {
  message: string;
  files: FileChange[];
}
/** A commit's signature as the signing tools on this device see it. */
export interface Signature {
  /** `unknown` when it could not be checked here, such as without the signer's key. */
  state: 'good' | 'untrusted' | 'expired' | 'revoked' | 'bad' | 'unknown';
  signer: string | null;
  key: string | null;
}
export interface StashDetails extends CommitDetails {
  oid: string;
}
export interface Diff {
  text: string;
  binary: boolean;
  truncated: boolean;
  image?: { before: string | null; after: string | null };
}
export type DiffSource =
  | 'staged'
  | 'unstaged'
  | 'untracked'
  | 'working'
  | 'commit'
  /** Between two commits; `oid` is "<from>..<head>", or "<from>.." for working files. */
  | 'compare'
  | 'conflict'
  | 'stash';
export interface FileSelection {
  file: FileChange;
  source: DiffSource;
  oid?: string;
}
export interface Mutation {
  /** Preserve local changes while switching branches, or (`move` only) pulling. */
  changes?: 'stash' | 'move';
  action: string;
  value?: string;
  /** For branch_rename: the branch's new name. */
  target?: string;
  /** For commit_selected: replace the tip named by `base` instead of adding a commit. */
  amend?: boolean;
  /** For commit_selected: leave out the pre-commit and commit-msg hooks. */
  skipHooks?: boolean;
  /** For commit_selected: add a Signed-off-by trailer for the committer. */
  signOff?: boolean;
  paths?: string[];
  force?: boolean;
  /**
   * For commit_selected: what to leave out of each partly selected file. Hunks
   * are named by exact text; `lines` positions count from the hunk's `@@` line (0).
   */
  hunks?: { path: string; exclude: string[]; lines?: { hunk: string; lines: number[] }[] }[];
  /** For conflict_resolve: the file contents the editor loaded. */
  expected?: string;
  /**
   * For branch_create and tag_create: the commit to start from instead of HEAD.
   * For file_restore: the commit whose version to bring back. For branch_delete and
   * remote_branch_delete: delete only while the branch is at this commit.
   */
  base?: string;
  /** For push: tags made in the app to push along with the branch. */
  tags?: string[];
  /** For rebase_interactive: commits after `base`, oldest first. */
  plan?: { action: 'pick' | 'squash' | 'fixup' | 'drop'; oid: string }[];
  /** For cherry_pick_many: full commit IDs, oldest first. */
  oids?: string[];
  /** For branches_delete: local branches and the commits they were listed at. */
  branches?: { name: string; oid: string }[];
}
/** A local branch that was merged, or whose branch on the remote is gone. */
export interface StaleBranch {
  name: string;
  oid: string;
  date: string;
  merged: boolean;
  gone: boolean;
  /** Commits that neither the default branch nor any remote branch has. */
  unmerged: number;
}
/** A commit the reflog remembers that no branch, tag or remote reaches any more. */
export interface LostCommit {
  oid: string;
  subject: string;
  author: string;
  /** When it was committed, and when HEAD or a branch last pointed at it (ISO 8601). */
  date: string;
  seen: string;
  /** HEAD, or the branch whose log remembers it. */
  reference: string;
  /** What moved away from it, as Git logged it, such as `reset: moving to HEAD~1`. */
  left?: string | null;
}
export interface StaleBranches {
  /** The default branch they were compared with, when there is one. */
  base: string | null;
  branches: StaleBranch[];
}
/**
 * Two branches compared like a pull request: commits only `head` has (ahead),
 * commits only `base` has (behind), and the files `head` changed since they forked.
 */
/** What is being compared: `head` with `base`, or the working files when `head` is null. */
export interface ComparisonTarget {
  base: string;
  head: string | null;
  /** From `base` itself rather than the merge base, as for commits and tags. */
  direct?: boolean;
}
export interface Comparison {
  base: string;
  head: string;
  mergeBase: string | null;
  /** The commit the files are compared from: the merge base, or `base` itself. */
  from: string | null;
  /** The files are the working files rather than `head`'s. */
  working: boolean;
  ahead: Commit[];
  behind: Commit[];
  files: FileChange[];
}
/** A repository's other working folders: linked worktrees, submodules and LFS. */
export interface Linked {
  worktrees: {
    path: string;
    head: string | null;
    /** Checked-out branch; null when detached. */
    branch: string | null;
    main: boolean;
    /** The working tree GitKitten has open. */
    current: boolean;
    locked: boolean;
    /** Its folder is gone; removing it only forgets it. */
    prunable: boolean;
  }[];
  submodules: {
    path: string;
    oid: string;
    state: 'ready' | 'uninitialized' | 'changed' | 'conflict';
  }[];
  lfs: { installed: boolean; used: boolean; tracking?: string };
}
/** How Git signs new commits, from the global Git configuration. */
/** Who new commits are by. */
export interface Identity {
  name: string;
  email: string;
}
export interface Signing {
  enabled: boolean;
  format: 'openpgp' | 'ssh' | 'x509';
  key: string;
}
export interface ConflictFile {
  versions?: { base: string | null; current: string | null; incoming: string | null };
  /** Worktree text with markers; null when missing, binary or too large. */
  text: string | null;
  binary: boolean;
  tooLarge: boolean;
  /** Whether the current and incoming versions exist (a missing side deleted the file). */
  ours: boolean;
  theirs: boolean;
}

export const isConflicted = (file: FileChange) =>
  ['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'].includes(file.index + file.worktree);

/** Operations GitKitten can continue or abort; others must be finished in a terminal. */
export const isResumable = (operation: string | null) =>
  operation === 'merge' ||
  operation === 'rebase' ||
  operation === 'cherry-pick' ||
  operation === 'revert';

/** What Git reports while it transfers, such as "Receiving objects" at 45%. */
export interface TransferProgress {
  phase: string;
  percent: number | null;
  /** Size and speed, when known. */
  detail: string | null;
}
/** A pull request or issue template from the repository. */
export interface Template {
  name: string;
  about?: string | null;
  title?: string | null;
  body: string;
}
/** Templates as committed at HEAD, and the text Git's commit.template names. */
export interface Templates {
  pull: Template[];
  issue: Template[];
  commit: string | null;
}
/** What a new repository starts with. Templates are named as GitHub lists them. */
export interface StarterFiles {
  readme: boolean;
  gitignore?: string;
  license?: string;
}
/** A repository that was cloned or initialized. */
export interface CreatedClone {
  path: string;
  /** Why some submodules could not be downloaded. */
  submoduleError: string | null;
}

/** Whether a request ended because the user cancelled it. */
export const isCancelled = (error: unknown) =>
  typeof error === 'object' && !!error && 'code' in error && error.code === 'cancelled';

/** Opening a folder failed because it, or the repository in it, is not there. */
export const repositoryMissing = (error: unknown) =>
  (typeof error === 'object' && !!error && 'code' in error && error.code === 'missing_folder') ||
  /not a git repository/i.test(errorMessage(error));

export function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error && 'message' in error)
    return displayPath(String(error.message));
  return displayPath(String(error));
}

/** Text with its first letter capitalised, for words that start a heading. */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function shortRef(name: string): string {
  return name.replace(/^refs\/(heads|remotes|tags)\//, '');
}
