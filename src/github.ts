// GitHub REST shapes GitKitten reads, and the pull request writes it can send.

export interface GitHubRemote {
  owner: string;
  repo: string;
  /** Local remote name, such as `origin`. */
  remote: string;
}

export interface GitHubRepository {
  default_branch: string;
  allow_merge_commit?: boolean;
  allow_squash_merge?: boolean;
  allow_rebase_merge?: boolean;
}

export interface PullRequest {
  number: number;
  title: string;
  html_url: string;
  body: string | null;
  draft: boolean;
  state?: 'open' | 'closed';
  merged?: boolean;
  /** Null while GitHub is still computing it. */
  mergeable?: boolean | null;
  mergeable_state?: string;
  additions?: number;
  deletions?: number;
  changed_files?: number;
  head: { ref: string; sha?: string };
  base?: { ref: string };
  user: { login: string };
  updated_at: string;
}

export interface PullRequestFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  /** Missing for binary or very large files. */
  patch?: string;
}

export type MergeMethod = 'merge' | 'squash' | 'rebase';
export type ReviewEvent = 'APPROVE' | 'COMMENT' | 'REQUEST_CHANGES';

export type PullAction =
  | { action: 'create'; title: string; body: string; head: string; base: string; draft: boolean }
  | { action: 'review'; number: number; event: ReviewEvent; body: string }
  | { action: 'merge'; number: number; method: MergeMethod; sha: string };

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
export function mergeBlocker(pr: PullRequest): string | null {
  if (pr.merged) return 'Already merged.';
  if (pr.state === 'closed') return 'This pull request is closed.';
  if (pr.draft) return 'Draft pull requests must be marked ready on GitHub first.';
  if (pr.mergeable === null || pr.mergeable === undefined)
    return 'GitHub is still checking whether this can merge. Refresh in a moment.';
  if (!pr.mergeable) return 'This branch has conflicts that must be resolved first.';
  if (pr.mergeable_state === 'blocked') return 'Required reviews or checks have not passed yet.';
  return null;
}
