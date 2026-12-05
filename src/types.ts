export type ThemeMode = 'system' | 'light' | 'dark';
export interface Appearance {
  theme: ThemeMode;
  accentColor: string;
}

export interface Settings extends Appearance {
  gitExecutable: string;
  githubClientId: string;
  recentRepositories: string[];
  /** "Open in editor": a known editor id, or `custom` with `editorPath`. */
  editor?: string;
  editorPath?: string;
}

export interface GitHubAccount {
  login: string;
  avatarUrl: string | null;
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
}
/** A project's branch against its upstream, from a background fetch. */
export interface RemoteStatus {
  upstream: string | null;
  ahead: number;
  behind: number;
  /** Whether this check reached the remote. */
  fetched: boolean;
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
  lines: { oid: string; text: string }[];
  commits: Record<string, { author: string; time: number; summary: string }>;
}
export interface CommitDetails {
  message: string;
  files: FileChange[];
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
  | 'conflict'
  | 'stash';
export interface FileSelection {
  file: FileChange;
  source: DiffSource;
  oid?: string;
}
export interface Mutation {
  /** Preserve local changes while switching branches. */
  changes?: 'stash' | 'move';
  action: string;
  value?: string;
  /** For branch_rename: the branch's new name. */
  target?: string;
  /** For commit_selected: replace the tip named by `base` instead of adding a commit. */
  amend?: boolean;
  paths?: string[];
  force?: boolean;
  /**
   * For commit_selected: what to leave out of each partly selected file. Hunks
   * are named by exact text; `lines` positions count from the hunk's `@@` line (0).
   */
  hunks?: { path: string; exclude: string[]; lines?: { hunk: string; lines: number[] }[] }[];
  /** For conflict_resolve: the file contents the editor loaded. */
  expected?: string;
  /** For branch_create and tag_create: the commit to start from instead of HEAD. */
  base?: string;
}
export interface ConflictFile {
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

export function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error && 'message' in error) return String(error.message);
  return String(error);
}

/** Text with its first letter capitalised, for words that start a heading. */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function shortRef(name: string): string {
  return name.replace(/^refs\/(heads|remotes|tags)\//, '');
}
