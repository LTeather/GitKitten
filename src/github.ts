// GitHub REST shapes GitKitten reads, and the pull request writes it can send.
import type { ReactionCounts } from './comments';
import type { PendingComment } from './reviewDraft';
import type { Snapshot } from './types';

export interface GitHubRemote {
  owner: string;
  repo: string;
  /** Local remote name, such as `origin`. */
  remote: string;
  /** The repository's page on its GitHub server. */
  webUrl?: string;
}

/** One CI result for a commit, from a check run or a commit status. */
export interface Check {
  name: string;
  state: 'success' | 'failure' | 'pending' | 'neutral' | 'skipped';
  url: string | null;
  /** When it ran; commit statuses do not say. */
  started_at?: string | null;
  completed_at?: string | null;
}
/** Overall CI state: any failure, else anything running, else success. */
export function checksSummary(checks: Check[]): Check['state'] | null {
  if (!checks.length) return null;
  if (checks.some((check) => check.state === 'failure')) return 'failure';
  if (checks.some((check) => check.state === 'pending')) return 'pending';
  return checks.some((check) => check.state === 'success') ? 'success' : 'neutral';
}

/** The GitHub Actions runs behind a commit's checks; other services have none. */
export function checkRuns(checks: Check[]) {
  const runs = new Map<number, Check['state'][]>();
  for (const { url, state } of checks) {
    const id = Number(/\/actions\/runs\/(\d+)(?:\/|$)/.exec(url ?? '')?.[1]);
    if (id) runs.set(id, [...(runs.get(id) ?? []), state]);
  }
  return [...runs].map(([id, states]) => ({
    id,
    running: states.includes('pending'),
    failed: states.includes('failure'),
  }));
}

/** A repository just created on GitHub to publish a local one to. */
export interface CreatedRepository {
  fullName: string;
  cloneUrl: string;
  htmlUrl: string;
}

export interface GitHubRepository {
  default_branch: string;
  allow_merge_commit?: boolean;
  allow_squash_merge?: boolean;
  allow_rebase_merge?: boolean;
  /** Whether pull requests may merge themselves once reviews and checks pass. */
  allow_auto_merge?: boolean;
}

export interface GitHubUser {
  login: string;
  avatar_url?: string | null;
}
export interface PullRequest {
  number: number;
  title: string;
  html_url: string;
  body: string | null;
  draft: boolean;
  state?: 'open' | 'closed';
  merged?: boolean;
  /** Lists report a merge by its time only. */
  merged_at?: string | null;
  requested_reviewers?: { login: string; avatar_url?: string | null }[];
  requested_teams?: { name: string }[];
  /** Null while GitHub is still computing it. */
  mergeable?: boolean | null;
  mergeable_state?: string;
  /** Set while GitHub will merge it once reviews and checks pass. */
  auto_merge?: { merge_method: MergeMethod; enabled_by?: GitHubUser | null } | null;
  additions?: number;
  deletions?: number;
  changed_files?: number;
  /** `repo` is null when the fork it came from was deleted. */
  head: { ref: string; sha?: string; repo?: { full_name: string } | null };
  base?: { ref: string };
  user: GitHubUser;
  updated_at: string;
}

export interface PullFilter {
  text: string;
  /** Opened by the account, or waiting for its review. */
  who: 'anyone' | 'mine' | 'review';
  closed: boolean;
}
/** A pull request as GitHub's search gives it: an issue, without the branches. */
export type FoundPull = Omit<PullRequest, 'head' | 'user' | 'draft'> & {
  draft?: boolean;
  user: GitHubUser | null;
  pull_request?: { merged_at?: string | null };
};
/** A found pull request for the list; opening it loads the rest. */
export const fromSearch = ({ pull_request, ...found }: FoundPull): PullRequest => ({
  ...found,
  draft: !!found.draft,
  user: found.user ?? { login: 'ghost' },
  merged_at: pull_request?.merged_at ?? null,
  head: { ref: '' },
});

/**
 * Branches a merged pull request no longer needs: local ones (its own, or the one
 * checked out for review) and its branch on GitHub, as full refs. Only those still at
 * the merged commit count, and never the default branch.
 */
export function mergedBranches(
  pr: PullRequest,
  snapshot: Pick<Snapshot, 'references' | 'defaultBranch'>,
  remote: GitHubRemote,
): string[] {
  const { ref, sha, repo } = pr.head;
  if (!sha) return [];
  const names = [`refs/heads/pr/${pr.number}`];
  if (![snapshot.defaultBranch, pr.base?.ref, 'main', 'master'].includes(ref)) {
    names.push(`refs/heads/${ref}`);
    // A fork's branch is not on this remote, whatever its name.
    if (repo?.full_name.toLowerCase() === `${remote.owner}/${remote.repo}`.toLowerCase())
      names.push(`refs/remotes/${remote.remote}/${ref}`);
  }
  return snapshot.references
    .filter((item) => item.oid === sha && names.includes(item.name))
    .map((item) => item.name);
}

/** Branches in words: "topic and pr/7 here, and topic on GitHub". */
export function branchPlaces(refs: string[]): string {
  const local = refs.filter((ref) => ref.startsWith('refs/heads/')).map((ref) => ref.slice(11));
  const remote = refs
    .filter((ref) => ref.startsWith('refs/remotes/'))
    .map((ref) => ref.split('/').slice(3).join('/'));
  if (local.length === 1 && local[0] === remote[0]) return `${local[0]} here and on GitHub`;
  return [
    local.length && `${local.join(' and ')} here`,
    remote.length && `${remote.join(' and ')} on GitHub`,
  ]
    .filter(Boolean)
    .join(', and ');
}

export function pullState(pr: PullRequest): 'Merged' | 'Closed' | 'Draft' | 'Open' {
  if (pr.merged || pr.merged_at) return 'Merged';
  if (pr.state === 'closed') return 'Closed';
  return pr.draft ? 'Draft' : 'Open';
}

export interface PullRequestFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  /** Missing for binary or very large files. */
  patch?: string;
}

/** Someone's review: an approval, a request for changes, or only a comment. */
export interface PullRequestReview {
  id: number;
  user: GitHubUser | null;
  body: string | null;
  state: string;
  /** Missing while the review is a draft. */
  submitted_at?: string | null;
}
export const reviewNotes: Record<string, string> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'requested changes',
  DISMISSED: 'reviewed (dismissed)',
};

/** A message in a pull request's conversation, or a review without one. */
export interface ConversationItem {
  key: string;
  subject: 'review' | 'issue_comment';
  id: number;
  reactions?: ReactionCounts;
  author: string;
  avatarUrl?: string | null;
  at: string;
  body: string;
  /** The review's state; null for an ordinary comment. */
  review: string | null;
}
/** Reviews and general comments, oldest first. Line comments show in the diff. */
export function conversation(
  reviews: PullRequestReview[],
  comments: {
    id: number;
    user: GitHubUser | null;
    body: string;
    created_at: string;
    reactions?: ReactionCounts;
  }[],
): ConversationItem[] {
  return [
    ...reviews
      // Line comments alone also make a review, with nothing to show here.
      .filter(
        (review) =>
          review.submitted_at &&
          review.state !== 'PENDING' &&
          (review.body || review.state !== 'COMMENTED'),
      )
      .map((review) => ({
        key: `review-${review.id}`,
        subject: 'review' as const,
        id: review.id,
        author: review.user?.login ?? 'ghost',
        avatarUrl: review.user?.avatar_url,
        at: review.submitted_at!,
        body: review.body ?? '',
        review: review.state,
      })),
    ...comments.map((comment) => ({
      key: `comment-${comment.id}`,
      subject: 'issue_comment' as const,
      id: comment.id,
      reactions: comment.reactions,
      author: comment.user?.login ?? 'ghost',
      avatarUrl: comment.user?.avatar_url,
      at: comment.created_at,
      body: comment.body,
      review: null,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));
}
/** Where each reviewer stands: their last approval or request for changes. */
export function reviewStates(reviews: PullRequestReview[]) {
  const states = new Map<string, string>();
  const sorted = reviews
    .filter((review) => review.submitted_at && review.state in reviewNotes)
    .sort((a, b) => a.submitted_at!.localeCompare(b.submitted_at!));
  for (const review of sorted) states.set(review.user?.login ?? 'ghost', review.state);
  return [...states]
    .filter(([, state]) => state !== 'DISMISSED')
    .map(([login, state]) => ({ login, approved: state === 'APPROVED' }));
}

/** A review comment on one line of a pull request's diff. */
export interface PullRequestComment {
  id: number;
  body: string;
  path: string;
  /** Null once the line is no longer in the diff (outdated). */
  line: number | null;
  side: 'LEFT' | 'RIGHT';
  in_reply_to_id?: number;
  user: GitHubUser;
  created_at: string;
  reactions?: ReactionCounts;
}
/** Comments grouped into threads: each root comment followed by its replies. */
export interface CommentThread {
  root: PullRequestComment;
  replies: PullRequestComment[];
}

/** Threads per file, keyed by `side:line` (or `outdated`), oldest first. */
export function commentThreads(comments: PullRequestComment[]) {
  const byId = new Map(comments.map((comment) => [comment.id, comment]));
  /** The comment that started the thread, which may since have been deleted. */
  const rootOf = (comment: PullRequestComment) => {
    let current = comment;
    for (let hops = 0; current.in_reply_to_id && hops < 100; hops++) {
      const parent = byId.get(current.in_reply_to_id);
      if (!parent) return current.in_reply_to_id;
      current = parent;
    }
    return current.id;
  };
  const threads = new Map<number, CommentThread>();
  const sorted = [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const comment of sorted) {
    const id = rootOf(comment);
    const thread = threads.get(id);
    if (thread) thread.replies.push(comment);
    else threads.set(id, { root: byId.get(id) ?? comment, replies: [] });
  }
  const files = new Map<string, Map<string, CommentThread[]>>();
  for (const thread of threads.values()) {
    const key = thread.root.line ? `${thread.root.side}:${thread.root.line}` : 'outdated';
    const file = files.get(thread.root.path) ?? new Map<string, CommentThread[]>();
    file.set(key, [...(file.get(key) ?? []), thread]);
    files.set(thread.root.path, file);
  }
  return files;
}

export type MergeMethod = 'merge' | 'squash' | 'rebase';
export type ReviewEvent = 'APPROVE' | 'COMMENT' | 'REQUEST_CHANGES';

export type PullAction =
  | { action: 'create'; title: string; body: string; head: string; base: string; draft: boolean }
  | {
      action: 'review';
      number: number;
      event: ReviewEvent;
      body: string;
      /** The commit its line comments are about, and the comments. */
      sha?: string;
      comments?: Omit<PendingComment, 'id'>[];
    }
  | { action: 'merge'; number: number; method: MergeMethod; sha: string }
  | { action: 'edit'; number: number; title: string; body: string }
  | { action: 'close'; number: number }
  | { action: 'reopen'; number: number }
  | { action: 'reviewer'; number: number; login: string; remove: boolean }
  | { action: 'draft'; number: number; draft: boolean }
  /** Mark a file as viewed by the signed-in person, or not. */
  | { action: 'viewed'; number: number; path: string; viewed: boolean }
  /** Merge the base branch into the pull request's branch, while its head is `sha`. */
  | { action: 'update_branch'; number: number; sha: string }
  /** Let GitHub merge the reviewed head once reviews and checks pass, or stop it. */
  | { action: 'auto_merge'; number: number; enable: true; method: MergeMethod; sha: string }
  | { action: 'auto_merge'; number: number; enable: false }
  | {
      action: 'comment';
      number: number;
      body: string;
      /** Reply to this comment's thread instead of starting one on a line. */
      replyTo?: number;
      sha?: string;
      path?: string;
      line?: number;
      side?: 'LEFT' | 'RIGHT';
    };

export const mergeMethods = (repo: GitHubRepository | null): MergeMethod[] => {
  const allowed = (['merge', 'squash', 'rebase'] as const).filter(
    (method) =>
      !repo ||
      repo[
        method === 'merge'
          ? 'allow_merge_commit'
          : method === 'squash'
            ? 'allow_squash_merge'
            : 'allow_rebase_merge'
      ] !== false,
  );
  return allowed.length ? allowed : ['merge'];
};

export const mergeLabel: Record<MergeMethod, string> = {
  merge: 'Create a merge commit',
  squash: 'Squash and merge',
  rebase: 'Rebase and merge',
};

/** Why a pull request cannot be merged right now, or null when it can. */
/** Files of a pull request marked viewed, and those changed since they were. */
export interface ViewedFiles {
  viewed: string[];
  dismissed: string[];
  /** False when the pull request has more files than were read. */
  complete: boolean;
}

/**
 * Whether GitHub could merge the pull request by itself once reviews and checks
 * pass: open, ready, without conflicts, and allowed in the repository.
 */
export const canAutoMerge = (pr: PullRequest, repo: GitHubRepository | null) =>
  !!repo?.allow_auto_merge &&
  !pr.merged &&
  pr.state !== 'closed' &&
  !pr.draft &&
  pr.mergeable !== false &&
  !!pr.head.sha;

export function mergeBlocker(pr: PullRequest): string | null {
  if (pr.merged) return 'Already merged.';
  if (pr.state === 'closed') return 'This pull request is closed.';
  if (pr.draft) return 'Draft pull requests must be marked ready before merging.';
  if (pr.mergeable === null || pr.mergeable === undefined)
    return 'GitHub is still checking whether this can merge. Refresh in a moment.';
  if (!pr.mergeable) return 'This branch has conflicts that must be resolved first.';
  if (pr.mergeable_state === 'blocked') return 'Required reviews or checks have not passed yet.';
  if (pr.mergeable_state === 'behind')
    return 'This branch must be updated with its base branch before it can merge.';
  return null;
}

/**
 * A commit author's account without asking GitHub, as for unpublished commits: from
 * GitHub's private email, or the user's own when the picture is theirs.
 */
export function accountLogin(
  email: string,
  avatar: string | null | undefined,
  own: { login: string; avatarUrl: string | null } | null | undefined,
  remote: GitHubRemote | null,
): string | null {
  const host = new URL(remote?.webUrl ?? 'https://github.com').hostname;
  const [, login, server] = /^(?:\d+\+)?([\w-]+)@users\.noreply\.(.+)$/i.exec(email) ?? [];
  if (login && server.toLowerCase() === host) return login;
  const picture = (url?: string | null) => url?.split('?')[0];
  return own && avatar && picture(avatar) === picture(own.avatarUrl) ? own.login : null;
}

/** Pictures by login, of the people GitHub sent one for. */
export const avatarsOf = (people?: { login?: string; avatar_url?: string | null }[] | null) =>
  Object.fromEntries(
    (people ?? []).flatMap(({ login, avatar_url }) =>
      login && avatar_url ? [[login, avatar_url]] : [],
    ),
  ) as Record<string, string>;

/** The address GitHub offers instead of a private email. */
export const noreplyEmail = (account: { id?: number; login: string }, host: string) =>
  account.id ? `${account.id}+${account.login}@users.noreply.${host.split(':')[0]}` : null;
