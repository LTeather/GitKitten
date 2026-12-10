import { invoke, isTauri } from '@tauri-apps/api/core';
import { recordActivity } from './activity';
import type {
  Blame,
  BranchPolicy,
  MergePreflight,
  Commit,
  CommitDetails,
  Signature,
  Comparison,
  ConflictFile,
  CreatedClone,
  Diff,
  Environment,
  Identity,
  Linked,
  Mutation,
  RemoteStatus,
  Settings,
  Signing,
  Snapshot,
  StaleBranches,
  LostCommit,
  StarterFiles,
  StashDetails,
  Templates,
} from './types';
import type {
  Check,
  CreatedRepository,
  FoundPull,
  GitHubRemote,
  PullAction,
  PullFilter,
  PullRequest,
  ViewedFiles,
} from './github';
import type { OpenRequest } from './openRequests';
import type { Alerts, StartedRun } from './alerts';
import type { Inbox } from './inbox';
import type { Security } from './security';
import type { HistoryFilter } from './historyFilter';
import type { CommentAction, Talk } from './comments';
import type { ReleaseAction } from './releases';
import type { Issue, IssueAction, IssueFilter, JobLog, RunAction } from './issues';

export const desktop = isTauri();

// Keep the IPC surface in one place: components never construct Git commands.
/**
 * Files in GitHub Desktop's order: by full path, case-sensitively, character by
 * character, as Git itself sorts them. New files sort among the rest rather than
 * after them, as `git status` would list them.
 */
export function byPath(a: { path: string }, b: { path: string }) {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}
const sortFiles = <T extends { files: { path: string }[] }>(value: T): T => ({
  ...value,
  files: [...value.files].sort(byPath),
});

export interface CommitGitHub {
  /** The author's account, when GitHub links the commit to one. */
  login?: string | null;
  avatarUrl: string | null;
  verified: boolean;
}

export const api = {
  environment: () => invoke<Environment>('environment'),
  saveSettings: (settings: Settings) => invoke<void>('save_settings', { settings }),
  repository: (path: string) => invoke<Snapshot>('repository', { path }).then(sortFiles),
  /**
   * Ahead/behind counts for a project's branch. With `fetch`, first fetches every
   * remote in the background, without credential prompts or touching the branch.
   */
  remoteStatus: (path: string, fetch: boolean) =>
    invoke<RemoteStatus>('remote_status', { path, fetch }),
  /** `hidden` references are left out when all of them are shown. */
  history: (path: string, limit: number, reference?: string, file?: string, hidden?: string[]) =>
    invoke<Commit[]>('history', {
      path,
      limit,
      reference: reference || null,
      file: file || null,
      hidden: hidden?.length ? hidden : null,
    }),
  /** Pull request, issue and commit message templates the repository suggests. */
  templates: (path: string) => invoke<Templates>('templates', { path }),
  /** Commits on `reference` that HEAD does not have yet. */
  mergeCount: (path: string, reference: string) =>
    invoke<number>('merge_count', { path, reference }),
  /** Local branches that were merged or whose remote branch is gone. */
  staleBranches: (path: string) => invoke<StaleBranches>('stale_branches', { path }),
  lostCommits: (path: string) => invoke<LostCommit[]>('lost_commits', { path }),
  mergePreflight: (path: string, target: string) =>
    invoke<MergePreflight>('merge_preflight', { path, target }),
  branchPolicy: (owner: string, repo: string, branch: string) =>
    invoke<BranchPolicy>('github_branch_policy', { owner, repo, branch }),
  /** The open pull request from a branch of the repository, if it has one. */
  githubBranchPull: (owner: string, repo: string, branch: string) =>
    invoke<PullRequest | null>('github_branch_pull', { owner, repo, branch }),
  /** Who last changed each line, now or as of commit `oid`. */
  blame: (path: string, file: string, oid?: string) => invoke<Blame>('blame', { path, file, oid }),
  stashDetails: (path: string, name: string) =>
    invoke<StashDetails>('stash_details', { path, name }).then(sortFiles),
  details: (path: string, oid: string) =>
    invoke<CommitDetails>('commit_details', { path, oid }).then(sortFiles),
  /** Null when the commit is not signed. */
  commitSignature: (path: string, oid: string) =>
    invoke<Signature | null>('commit_signature', { path, oid }),
  diff: (
    path: string,
    file: string,
    source: string,
    oid?: string,
    context = 3,
    ignoreWhitespace = false,
  ) =>
    invoke<Diff>('file_diff', { path, file, source, oid: oid || null, context, ignoreWhitespace }),
  conflictFile: (path: string, file: string) =>
    invoke<ConflictFile>('conflict_file', { path, file }),
  mutate: (path: string, request: Mutation) =>
    recordActivity(path, request.action, () => invoke<string>('mutate', { path, request })),
  openTerminal: (path: string) => invoke<void>('open_terminal', { path }),
  /** Show the repository's folder in the file manager, or open it in the editor. */
  openFolder: (path: string, action: 'reveal' | 'editor') =>
    invoke<void>('open_folder', { path, action }),
  /** Enable exactly these items of the macOS menu bar. */
  setMenuActions: (actions: string[]) => invoke<void>('set_menu_actions', { actions }),
  /** Follow changes in one repository, or in none. */
  watch: (path: string | null) => invoke<void>('watch_repository', { path }),
  /** What `head` has that `base` lacks, and its changed files. */
  /** `head` null compares the working files; `direct` skips the merge base. */
  compare: (path: string, base: string, head: string | null, direct = false) =>
    invoke<Comparison>('compare', { path, base, head, direct }).then(sortFiles),
  /** Linked worktrees, submodules and Git LFS status. */
  linked: (path: string) => invoke<Linked>('linked', { path }),
  /** Commit signing from the global Git configuration. */
  signing: () => invoke<Signing>('signing'),
  saveSigning: (signing: Signing) => invoke<void>('save_signing', { signing }),
  /** The name and email for new commits, from the global Git configuration. */
  identity: () => invoke<Identity>('identity'),
  saveIdentity: (identity: Identity) => invoke<void>('save_identity', { identity }),
  /** What GitKitten was last asked to open from outside, handed over once. */
  openRequest: () => invoke<OpenRequest | null>('open_request'),
  /** Whether "Open with GitHub Desktop" links open GitKitten. */
  githubLinks: () => invoke<GitHubLinkState>('github_links'),
  saveGitHubLinks: (enabled: boolean) => invoke<void>('save_github_links', { enabled }),
  create: (destination: string, remote?: string, files?: StarterFiles) =>
    invoke<CreatedClone>('create_repository', {
      destination,
      remote: remote || null,
      files: files ?? null,
    }),
  /** Answer the question asked when the app is closed while Git is working. */
  quit: (when: 'now' | 'finished' | 'stay') => invoke<void>('quit', { when }),
  /** Stop a folder's clone, fetch, pull or push; false when it is too late to. */
  cancelTransfer: (path: string) => invoke<boolean>('cancel_transfer', { path }),
  github: <T>(resource: string, page = 1, owner?: string, repo?: string, number?: number) =>
    invoke<T>('github_get', {
      resource,
      page,
      owner: owner || null,
      repo: repo || null,
      number: number ?? null,
    }),
  githubPull: <T>(owner: string, repo: string, request: PullAction) =>
    invoke<T>('github_pull', { owner, repo, request }),
  /** The pull request's files the signed-in person marked as viewed. */
  githubViewedFiles: (owner: string, repo: string, number: number) =>
    invoke<ViewedFiles>('github_viewed_files', { owner, repo, number }),
  githubIssue: <T>(owner: string, repo: string, request: IssueAction) =>
    invoke<T>('github_issue', { owner, repo, request }),
  /** Edit, delete or react to a comment, or resolve a review thread. */
  githubComment: <T>(owner: string, repo: string, request: CommentAction) =>
    invoke<T>('github_comment', { owner, repo, request }),
  /** The account's own reactions in an issue or pull request, and its review threads. */
  githubTalk: (owner: string, repo: string, number: number) =>
    invoke<Talk>('github_talk', { owner, repo, number }),
  githubRelease: <T>(owner: string, repo: string, request: ReleaseAction) =>
    invoke<T>('github_release', { owner, repo, request }),
  /** Whether GitHub has a tag, which a local one may not have been pushed as. */
  githubHasTag: (owner: string, repo: string, tag: string) =>
    invoke<boolean>('github_has_tag', { owner, repo, tag }),
  githubSearchIssues: (owner: string, repo: string, filter: IssueFilter, page: number) =>
    invoke<{ total_count: number; items: Issue[] }>('github_search_issues', {
      owner,
      repo,
      filter,
      page,
    }),
  githubSearchPulls: (owner: string, repo: string, filter: PullFilter, page: number) =>
    invoke<{ total_count: number; items: FoundPull[] }>('github_search_pulls', {
      owner,
      repo,
      filter,
      page,
    }),
  /** Review requests and failing pull requests across the account's repositories. */
  githubAlerts: () => invoke<Alerts>('github_alerts'),
  /** Pull requests and issues waiting for the account, read when the inbox opens. */
  githubInbox: () => invoke<Inbox>('github_inbox'),
  /** A repository's open Dependabot and code scanning alerts. */
  githubSecurity: (owner: string, repo: string) =>
    invoke<Security>('github_security', { owner, repo }),
  /** Commits the base branch has that a pull request's head commit lacks. */
  githubBehind: (owner: string, repo: string, base: string, head: string) =>
    invoke<number>('github_behind', { owner, repo, base, head }),
  /** The latest workflow runs an account started in a repository. */
  githubStartedRuns: (owner: string, repo: string, login: string) =>
    invoke<StartedRun[]>('github_started_runs', { owner, repo, login }),
  /** Show a desktop notification. */
  notify: (title: string, body: string) => invoke<void>('notify', { title, body }),
  /** Open a link outside GitHub, after the user confirmed its address. */
  openExternal: (url: string) => invoke<void>('open_external', { url }),
  githubRun: (owner: string, repo: string, request: RunAction) =>
    invoke<unknown>('github_run', { owner, repo, request }),
  /** A workflow's file on a branch; null when the branch does not have it. */
  githubWorkflowFile: (owner: string, repo: string, file: string, branch: string) =>
    invoke<string | null>('github_workflow_file', { owner, repo, file, branch }),
  /** The end of a finished workflow job's log. */
  githubJobLog: (owner: string, repo: string, job: number) =>
    invoke<JobLog>('github_job_log', { owner, repo, job }),
  githubRemote: (path: string) => invoke<GitHubRemote | null>('github_remote', { path }),
  beginLogin: () => invoke<DeviceLogin>('github_begin'),
  pollLogin: () => invoke<{ status: string }>('github_poll'),
  cancelLogin: () => invoke<void>('github_cancel'),
  signOut: () => invoke<void>('github_sign_out'),
  checkoutPr: (path: string, remote: string, number: number) =>
    invoke<void>('checkout_pr', { path, remote, number }),
  /**
   * Avatar URLs for the authors of 100 commits, keyed by lower-case email: those
   * reachable from `from`, or the default branch's latest.
   */
  authorAvatars: (owner: string, repo: string, from?: string) =>
    invoke<Record<string, string>>('author_avatars', { owner, repo, from: from ?? null }),
  authorAvatar: (email: string) => invoke<string | null>('author_avatar', { email }),
  /** The author's GitHub avatar and whether GitHub verified the signature. */
  commitGitHub: (owner: string, repo: string, oid: string) =>
    invoke<CommitGitHub>('commit_github', { owner, repo, oid }),
  /** Commits anywhere in history matching a message, author or ID, newest first. */
  /** Commits matching a message, author or ID; with `content`, commits that added or removed the text. */
  searchHistory: (path: string, query: string, content = false, filter?: HistoryFilter) =>
    invoke<Commit[]>('search_history', { path, query, content, filter }),
  /** A commit as a `git format-patch` email patch. */
  commitPatch: (path: string, oid: string) => invoke<string>('commit_patch', { path, oid }),
  /** Tags on the current branch's history that its remote does not have. */
  unpushedTags: (path: string) => invoke<string[]>('unpushed_tags', { path }),
  /** CI check runs and commit statuses for one commit. */
  githubChecks: (owner: string, repo: string, sha: string) =>
    invoke<Check[]>('github_checks', { owner, repo, sha }),
  /** Create an empty repository on the signed-in account, to publish to. */
  githubCreateRepository: (name: string, description: string, isPrivate: boolean) =>
    invoke<CreatedRepository>('github_create_repository', {
      name,
      description,
      private: isPrivate,
    }),
  /** `line` is where the editor should start. */
  fileAction: (path: string, file: string, action: 'reveal' | 'editor' | 'open', line?: number) =>
    invoke<void>('file_action', { path, file, action, line }),
  openUrl: (url: string) => invoke<void>('open_url', { url }),
  credentialAnswer: (id: string, value: string | null) =>
    invoke<void>('credential_answer', { id, value }),
};

export interface GitHubLinkState {
  supported: boolean;
  enabled: boolean;
}

export interface DeviceLogin {
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}
