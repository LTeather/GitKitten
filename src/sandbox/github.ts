// A simulated GitHub for the browser sandbox: repositories, pull requests,
// reviews and merges, answering with the REST shapes the app reads.
import { gitignores, licenses } from './templates';
import { sampleAvatar, sampleUser } from './avatars';
import type {
  Check,
  CreatedRepository,
  MergeMethod,
  PullAction,
  PullRequestComment,
  PullRequestReview,
  FoundPull,
  PullFilter,
} from '../github';
import { progressState } from '../issues';
import type { Alerts, StartedRun } from '../alerts';
import type { Inbox, InboxItem } from '../inbox';
import {
  reactions,
  type CommentAction,
  type ReactionCounts,
  type Subject,
  type Talk,
} from '../comments';
import { validTag, type Release, type ReleaseAction } from '../releases';
import type { Security } from '../security';
import type {
  IssueFilter,
  IssueAction,
  IssueComment,
  JobLog,
  RunAction,
  WorkflowJob,
} from '../issues';
import { workflowInputs } from '../workflowInputs';
import { githubPatch, isBinaryContent, lineCounts } from './diff';
import { fail, mergeTrees, type ObjectStore, type Person, type RemoteServer } from './repo';

export interface SandboxPull {
  number: number;
  title: string;
  body: string;
  head: string;
  base: string;
  draft: boolean;
  user: string;
  state: 'open' | 'closed';
  merged: boolean;
  /** Where its branches were when it was merged. */
  tips?: { head: string; base: string };
  updated: number;
  /** In GitHub's REST shape, like the comments. */
  reviews: PullRequestReview[];
  /** General comments, not on a line. */
  discussion?: IssueComment[];
  /** People asked for a review. */
  reviewers?: string[];
  /** Line comments, in GitHub's REST shape. */
  comments?: PullRequestComment[];
  /** Files the viewer marked as viewed. */
  viewed?: string[];
  /** Merged by GitHub once nothing blocks it. */
  autoMerge?: MergeMethod;
}
export interface SandboxIssue {
  number: number;
  title: string;
  body: string;
  user: string;
  labels: string[];
  assignees?: string[];
  state: 'open' | 'closed';
  reason: 'completed' | 'not_planned' | null;
  updated: number;
  comments: IssueComment[];
  /** Commits whose `Closes #n` has already been applied, so reopening sticks. */
  closedBy?: Set<string>;
}
export interface SandboxRun {
  id: number;
  name: string;
  title: string;
  number: number;
  event: string;
  branch: string;
  sha: string;
  created: number;
  jobs: (WorkflowJob & { log: string })[];
  /** Counts up with each re-run. */
  attempt?: number;
  /** Jobs running again, which pass when their time is up. */
  rerun?: { jobs: Set<number>; until: number };
}
/** How long a simulated re-run takes. */
export const RERUN_TIME = 8000;
export interface ServerRepo extends RemoteServer {
  key: string;
  private: boolean;
  description: string;
  defaultBranch: string;
  pulls: SandboxPull[];
  nextNumber: number;
  issues?: SandboxIssue[];
  labels?: string[];
  people?: string[];
  runs?: SandboxRun[];
  /** Workflows and their files, the same on every branch. */
  workflows?: { id: number; name: string; path: string; text: string }[];
  /** In GitHub's REST shape, newest first. */
  releases?: Release[];
  /** Who reacted, by `subject:id` and then reaction. */
  reactions?: Map<string, Map<string, Set<string>>>;
  /** Who resolved a review thread, by its first comment. */
  resolved?: Map<number, string>;
  /** CI results by commit, as check runs and statuses would report them. */
  checks?: Map<string, Check[]>;
  /** Open security alerts; without them, both kinds are turned off. */
  security?: Security;
}

const rejected = (message: string, status: number, code = 'github_request') =>
  fail(`${message} (HTTP ${status}). Check account access or try again later.`, code);

/** A run is finished when all its jobs are, and failed when any of them is. */
function runState(run: SandboxRun) {
  if (run.jobs.some((job) => job.status !== 'completed'))
    return { status: 'in_progress', conclusion: null };
  const results = run.jobs.map((job) => job.conclusion);
  return {
    status: 'completed',
    conclusion: results.includes('failure')
      ? 'failure'
      : results.includes('cancelled')
        ? 'cancelled'
        : 'success',
  };
}
function finish(job: WorkflowJob, conclusion: string) {
  const at = new Date().toISOString();
  job.status = 'completed';
  job.conclusion = conclusion;
  job.completed_at = at;
  for (const step of job.steps ?? [])
    if (step.status !== 'completed')
      Object.assign(step, { status: 'completed', conclusion, completed_at: at });
}
/** Start a job again: its steps then run one after another until the re-run is up. */
function restart(job: WorkflowJob) {
  job.status = 'in_progress';
  job.conclusion = null;
  job.started_at = new Date().toISOString();
  job.completed_at = null;
  if (!job.steps?.length)
    job.steps = [
      { name: 'Set up job', number: 1, status: 'queued', conclusion: null },
      { name: 'Run', number: 2, status: 'queued', conclusion: null },
    ];
  for (const step of job.steps)
    Object.assign(step, {
      status: 'queued',
      conclusion: null,
      started_at: null,
      completed_at: null,
    });
}
/** Move a running job's steps along with the time, as GitHub would report them. */
function advance(job: WorkflowJob, until: number) {
  const steps = job.steps ?? [];
  if (job.status === 'completed' || !job.started_at || !steps.length) return;
  const start = Date.parse(job.started_at);
  const each = (until - start) / steps.length;
  const now = Date.now();
  steps.forEach((step, index) => {
    const begins = start + index * each;
    const ends = begins + each;
    if (now >= ends)
      Object.assign(step, {
        status: 'completed',
        conclusion: 'success',
        started_at: new Date(begins).toISOString(),
        completed_at: new Date(ends).toISOString(),
      });
    else if (now >= begins)
      Object.assign(step, { status: 'in_progress', started_at: new Date(begins).toISOString() });
  });
}
const stamp = (lines: string[]) =>
  lines
    .map(
      (line, index) => `2026-12-05T09:30:${String(index % 60).padStart(2, '0')}.0000000Z ${line}`,
    )
    .join('\n');
export const passingLog = (job: string) =>
  stamp([
    `##[group]Run npm run ${job}`,
    `\u001b[36;1mnpm run ${job}\u001b[0m`,
    '\u001b[36;1mshell:\u001b[0m /usr/bin/bash -e {0}',
    '##[endgroup]',
    `> idle-airways@0.8.0 ${job}`,
    '\u001b[2m  runway checks\u001b[22m',
    '\u001b[33mwarn\u001b[39m gate B7 has no lights configured',
    '\u001b[32m✓\u001b[0m Finished without problems \u001b[90m(1.4s)\u001b[0m',
    'Cleaning up orphan processes',
  ]);
export const failingLog = (job: string, output: string[]) =>
  stamp([
    `##[group]Run npm run ${job}`,
    `\u001b[36;1mnpm run ${job}\u001b[0m`,
    '##[endgroup]',
    `> idle-airways@0.8.0 ${job}`,
    ...output,
    '##[error]Process completed with exit code 1.',
    'Cleaning up orphan processes',
  ]);

/** GitHub's colours for the sample labels. */
const labelColors: Record<string, string> = {
  bug: 'd73a4a',
  board: '5319e7',
  documentation: '0075ca',
  enhancement: 'a2eeef',
  'good first issue': '7057ff',
};
const labelled = (name: string) => ({ name, color: labelColors[name] ?? 'ededed' });

export class GitHubServer {
  repos = new Map<string, ServerRepo>();
  /** Comment IDs are unique across a repository, as changes name nothing else. */
  private nextId = 1000;

  constructor(
    public store: ObjectStore,
    public viewer: { login: string } & Person,
  ) {}

  authorAvatars(owner: string, name: string, from?: string | null) {
    const repo = this.repo(owner, name);
    const tip = from ?? repo.refs.get(repo.defaultBranch);
    if (!tip) return {};
    const avatars: Record<string, string> = {};
    for (const oid of [...this.store.ancestors(tip)].slice(0, 100)) {
      const { email } = this.store.get(oid);
      const avatar = sampleAvatar(email);
      if (avatar) avatars[email.toLowerCase()] = avatar;
    }
    return avatars;
  }

  repo(owner?: string | null, name?: string | null) {
    return this.repos.get(`${owner}/${name}`) ?? rejected('Not Found', 404);
  }
  byUrl(url: string) {
    const match = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(\.git)?\/?$/.exec(url);
    return match ? (this.repos.get(`${match[1]}/${match[2]}`) ?? null) : null;
  }

  private pull(repo: ServerRepo, number?: number | null) {
    return repo.pulls.find((pull) => pull.number === number) ?? rejected('Not Found', 404);
  }
  private tips(repo: ServerRepo, pull: SandboxPull) {
    // A merged pull request keeps its commits, even once its branch is deleted.
    if (pull.tips) return pull.tips;
    const head = repo.refs.get(pull.head) ?? rejected('Head branch was deleted', 422);
    const base = repo.refs.get(pull.base) ?? rejected('Base branch was deleted', 422);
    return { head, base };
  }
  /** The base tree with the pull request merged in, or conflicts. */
  private preview(repo: ServerRepo, pull: SandboxPull) {
    const { head, base } = this.tips(repo, pull);
    const ancestor = this.store.mergeBase(base, head);
    return {
      head,
      base,
      ancestor,
      ...mergeTrees(
        ancestor ? this.store.get(ancestor).tree : {},
        this.store.get(base).tree,
        this.store.get(head).tree,
        { ours: pull.base, theirs: pull.head },
      ),
    };
  }
  private reactionCounts(repo: ServerRepo, subject: Subject, id: number): ReactionCounts {
    const given = repo.reactions?.get(`${subject}:${id}`);
    return Object.fromEntries(
      reactions.map(({ content }) => [content, given?.get(content)?.size ?? 0]),
    );
  }
  /** Copies, like a network response: the app must not share the server's comments. */
  private sendComment<T extends { id: number; user: { login: string } | null }>(
    repo: ServerRepo,
    subject: Subject,
    comment: T,
  ) {
    return {
      ...comment,
      user: comment.user ? sampleUser(comment.user.login) : null,
      reactions: this.reactionCounts(repo, subject, comment.id),
    };
  }
  private summary(repo: ServerRepo, pull: SandboxPull) {
    return {
      number: pull.number,
      title: pull.title,
      html_url: `https://github.com/${repo.key}/pull/${pull.number}`,
      body: pull.body,
      draft: pull.draft,
      state: pull.state,
      merged_at: pull.merged ? new Date(pull.updated).toISOString() : null,
      requested_reviewers: (pull.reviewers ?? []).map(sampleUser),
      requested_teams: [],
      head: {
        ref: pull.head,
        sha: pull.tips?.head ?? repo.refs.get(pull.head),
        repo: { full_name: repo.key },
      },
      user: sampleUser(pull.user),
      updated_at: new Date(pull.updated).toISOString(),
      auto_merge: pull.autoMerge
        ? { merge_method: pull.autoMerge, enabled_by: sampleUser(this.viewer.login) }
        : null,
    };
  }
  private files(repo: ServerRepo, pull: SandboxPull) {
    const { head, base } = this.tips(repo, pull);
    const ancestor = this.store.mergeBase(base, head);
    const before = ancestor ? this.store.get(ancestor).tree : {};
    const after = this.store.get(head).tree;
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .sort()
      .filter((path) => before[path] !== after[path])
      .map((path) => {
        const [a, b] = [before[path] ?? null, after[path] ?? null];
        return {
          filename: path,
          status: a === null ? 'added' : b === null ? 'removed' : 'modified',
          // GitHub counts no lines and sends no patch for binary files.
          additions: 0,
          deletions: 0,
          ...lineCounts(a, b),
          ...(isBinaryContent(a) || isBinaryContent(b) ? {} : { patch: githubPatch(a, b) }),
        };
      });
  }

  get(
    resource: string,
    page: number,
    owner?: string | null,
    name?: string | null,
    number?: number | null,
  ) {
    if (resource === 'user')
      return { ...sampleUser(this.viewer.login), name: this.viewer.name, id: 2026 };
    if (resource === 'repos')
      return page > 1
        ? []
        : [...this.repos.values()].map((repo, id) => ({
            id,
            full_name: repo.key,
            private: repo.private,
            clone_url: `https://github.com/${repo.key}.git`,
            ssh_url: `git@github.com:${repo.key}.git`,
            description: repo.description,
          }));
    if (resource === 'gitignores') return Object.keys(gitignores);
    if (resource === 'licenses')
      return Object.entries(licenses).map(([key, { name }]) => ({ key, name }));
    const repo = this.repo(owner, name);
    switch (resource) {
      case 'repo':
        return {
          default_branch: repo.defaultBranch,
          allow_merge_commit: true,
          allow_squash_merge: true,
          allow_rebase_merge: true,
          allow_auto_merge: true,
        };
      case 'labels':
        return page > 1 ? [] : (repo.labels ?? []).map(labelled);
      case 'assignees':
        return page > 1
          ? []
          : (repo.people ?? [this.viewer.login]).map((login, index) => ({
              ...sampleUser(login),
              id: index + 1,
            }));
      case 'pulls':
      case 'pulls_closed':
        return page > 1
          ? []
          : repo.pulls
              .filter((pull) => pull.state === (resource === 'pulls' ? 'open' : 'closed'))
              .sort((a, b) => b.updated - a.updated)
              .map((pull) => this.summary(repo, pull));
      case 'pull': {
        const pull = this.pull(repo, number);
        const files = this.files(repo, pull);
        const open = pull.state === 'open';
        const conflicts = open && this.preview(repo, pull).conflicts.size > 0;
        return {
          ...this.summary(repo, pull),
          state: pull.state,
          merged: pull.merged,
          mergeable: open ? !conflicts : null,
          mergeable_state: !open ? 'unknown' : pull.draft ? 'draft' : conflicts ? 'dirty' : 'clean',
          additions: files.reduce((sum, file) => sum + file.additions, 0),
          deletions: files.reduce((sum, file) => sum + file.deletions, 0),
          changed_files: files.length,
          base: { ref: pull.base },
        };
      }
      case 'pull_files':
        return page > 1 ? [] : this.files(repo, this.pull(repo, number));
      case 'pull_comments':
        return page > 1
          ? []
          : (this.pull(repo, number).comments ?? []).map((item) =>
              this.sendComment(repo, 'pull_comment', item),
            );
      case 'pull_reviews':
        return page > 1
          ? []
          : this.pull(repo, number).reviews.map((item) => ({
              ...item,
              user: item.user ? sampleUser(item.user.login) : null,
            }));
      case 'issues':
      case 'issues_closed': {
        this.closeFromCommits(repo);
        const state = resource === 'issues' ? 'open' : 'closed';
        // Like GitHub, pull requests are listed as issues too.
        const pulls = repo.pulls
          .filter((pull) => pull.state === state)
          .map((pull) => ({
            updated: pull.updated,
            item: {
              ...this.summary(repo, pull),
              state,
              labels: [],
              comments: pull.comments?.length ?? 0,
              pull_request: {},
            },
          }));
        const issues = (repo.issues ?? [])
          .filter((issue) => issue.state === state)
          .map((issue) => ({ updated: issue.updated, item: this.issue(repo, issue) }));
        return page > 1
          ? []
          : [...issues, ...pulls].sort((a, b) => b.updated - a.updated).map(({ item }) => item);
      }
      case 'issue': {
        this.closeFromCommits(repo);
        // A pull request is an issue too, and only there has reactions.
        const pull = repo.pulls.find((item) => item.number === number);
        return pull
          ? {
              ...this.summary(repo, pull),
              reactions: this.reactionCounts(repo, 'issue', pull.number),
            }
          : this.issue(repo, this.findIssue(repo, number));
      }
      case 'releases':
        return page > 1 ? [] : structuredClone(repo.releases ?? []);
      case 'issue_comments': {
        if (page > 1) return [];
        // A pull request's general comments are issue comments too.
        const pull = repo.pulls.find((item) => item.number === number);
        const comments = pull ? (pull.discussion ?? []) : this.findIssue(repo, number).comments;
        return comments.map((comment) => this.sendComment(repo, 'issue_comment', comment));
      }
      case 'runs': {
        const runs = page > 1 ? [] : (repo.runs ?? []);
        return {
          total_count: repo.runs?.length ?? 0,
          workflow_runs: [...runs]
            .sort((a, b) => b.created - a.created)
            .map((run) => {
              this.settle(run);
              return {
                id: run.id,
                name: run.name,
                display_title: run.title,
                run_number: run.number,
                event: run.event,
                head_branch: run.branch,
                head_sha: run.sha,
                html_url: `https://github.com/${repo.key}/actions/runs/${run.id}`,
                created_at: new Date(run.created).toISOString(),
                run_started_at: run.jobs
                  .map((job) => job.started_at)
                  .filter(Boolean)
                  .sort()[0],
                ...runState(run),
              };
            }),
        };
      }
      case 'workflows':
        return {
          total_count: repo.workflows?.length ?? 0,
          workflows: (page > 1 ? [] : (repo.workflows ?? [])).map(({ text: _, ...workflow }) => ({
            ...workflow,
            state: 'active',
          })),
        };
      case 'run_jobs': {
        const run = this.findRun(repo, number);
        this.settle(run);
        if (run.rerun) for (const job of run.jobs) advance(job, run.rerun.until);
        return {
          total_count: run.jobs.length,
          jobs: page > 1 ? [] : run.jobs.map(({ log: _, ...job }) => structuredClone(job)),
        };
      }
      default:
        return fail('Unsupported GitHub resource', 'invalid_request');
    }
  }

  private issue(repo: ServerRepo, issue: SandboxIssue) {
    return {
      number: issue.number,
      title: issue.title,
      html_url: `https://github.com/${repo.key}/issues/${issue.number}`,
      body: issue.body,
      state: issue.state,
      state_reason: issue.reason,
      user: sampleUser(issue.user),
      labels: issue.labels.map(labelled),
      assignees: (issue.assignees ?? []).map(sampleUser),
      comments: issue.comments.length,
      reactions: this.reactionCounts(repo, 'issue', issue.number),
      updated_at: new Date(issue.updated).toISOString(),
    };
  }
  private findIssue(repo: ServerRepo, number?: number | null) {
    return repo.issues?.find((issue) => issue.number === number) ?? rejected('Not Found', 404);
  }
  /** `Closes #12` takes effect when the commit reaches the default branch. */
  private closeFromCommits(repo: ServerRepo) {
    const tip = repo.refs.get(repo.defaultBranch);
    if (!tip || !repo.issues?.length) return;
    for (const oid of this.store.ancestors(tip)) {
      const { message } = this.store.get(oid);
      for (const match of message.matchAll(
        /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):? #(\d+)\b/gi,
      )) {
        const issue = repo.issues.find((item) => item.number === Number(match[1]));
        if (!issue || issue.closedBy?.has(oid)) continue;
        (issue.closedBy ??= new Set()).add(oid);
        if (issue.state === 'closed') continue;
        Object.assign(issue, { state: 'closed', reason: 'completed', updated: Date.now() });
      }
    }
  }
  writeIssue(owner: string, name: string, request: IssueAction) {
    const repo = this.repo(owner, name);
    const now = Date.now();
    if (request.action === 'create') {
      if (!request.title.trim()) rejected('Validation Failed: title is missing', 422);
      const issue: SandboxIssue = {
        number: repo.nextNumber++,
        title: request.title.trim(),
        body: request.body,
        user: this.viewer.login,
        labels: [],
        state: 'open',
        reason: null,
        updated: now,
        comments: [],
      };
      (repo.issues ??= []).push(issue);
      return this.issue(repo, issue);
    }
    const pull = repo.pulls.find((pull) => pull.number === request.number);
    if (pull && request.action === 'comment') {
      // Like GitHub, pull requests take comments as issues do, even once closed.
      if (!request.body.trim()) rejected('Validation Failed: body is missing', 422);
      const discussion = (pull.discussion ??= []);
      const comment: IssueComment = {
        id: this.nextId++,
        body: request.body,
        user: sampleUser(this.viewer.login),
        created_at: new Date(now).toISOString(),
      };
      discussion.push(comment);
      pull.updated = now;
      return { ...comment };
    }
    const issue = this.findIssue(repo, request.number);
    issue.updated = now;
    if (request.action === 'edit') {
      if (!request.title.trim()) rejected('Validation Failed: title is missing', 422);
      Object.assign(issue, { title: request.title.trim(), body: request.body });
      return this.issue(repo, issue);
    }
    if (request.action === 'label') {
      if (request.remove) issue.labels = issue.labels.filter((label) => label !== request.label);
      else if (!issue.labels.includes(request.label)) issue.labels.push(request.label);
      return issue.labels.map(labelled);
    }
    if (request.action === 'assign') {
      const others = (issue.assignees ?? []).filter((login) => login !== request.login);
      issue.assignees = request.remove ? others : [...others, request.login];
      return this.issue(repo, issue);
    }
    if (request.action === 'comment') {
      if (!request.body.trim()) rejected('Validation Failed: body is missing', 422);
      const comment: IssueComment = {
        id: this.nextId++,
        body: request.body,
        user: sampleUser(this.viewer.login),
        created_at: new Date(now).toISOString(),
      };
      issue.comments.push(comment);
      return { ...comment };
    }
    issue.state = request.action === 'close' ? 'closed' : 'open';
    issue.reason = request.action === 'close' ? request.reason : null;
    return this.issue(repo, issue);
  }

  /** A comment anywhere in the repository, and the list it is in. */
  private findComment(repo: ServerRepo, subject: Subject, id: number) {
    const lists: { id: number; body: string | null; user: { login: string } | null }[][] =
      subject === 'pull_comment'
        ? repo.pulls.map((pull) => pull.comments ?? [])
        : [
            ...(repo.issues ?? []).map((issue) => issue.comments),
            ...repo.pulls.map((pull) => pull.discussion ?? []),
          ];
    const list = lists.find((items) => items.some((item) => item.id === id));
    if (!list) return rejected('Not Found', 404);
    return { list, comment: list.find((item) => item.id === id)! };
  }
  writeComment(owner: string, name: string, request: CommentAction) {
    const repo = this.repo(owner, name);
    const { login } = this.viewer;
    if (request.action === 'resolve') {
      const root = Number(request.thread.replace('thread-', ''));
      this.findComment(repo, 'pull_comment', root);
      const resolved = (repo.resolved ??= new Map());
      if (request.resolved) resolved.set(root, login);
      else resolved.delete(root);
      return {
        id: request.thread,
        comments: [],
        resolved: request.resolved,
        resolvedBy: resolved.get(root) ?? null,
        canChange: true,
      };
    }
    if (request.action === 'react') {
      if (request.subject === 'issue') this.get('issue', 1, owner, name, request.id);
      else if (request.subject === 'review') {
        if (!this.pull(repo, request.pull).reviews.some((item) => item.id === request.id))
          rejected('Not Found', 404);
      } else this.findComment(repo, request.subject, request.id);
      const key = `${request.subject}:${request.id}`;
      const given = (repo.reactions ??= new Map()).get(key) ?? new Map<string, Set<string>>();
      repo.reactions.set(key, given);
      const people = given.get(request.content) ?? new Set<string>();
      given.set(request.content, people);
      if (request.remove) people.delete(login);
      else people.add(login);
      return null;
    }
    const review =
      request.subject === 'review' && request.action === 'edit'
        ? this.pull(repo, request.pull).reviews.find((item) => item.id === request.id)
        : undefined;
    const found = review
      ? { list: [], comment: review }
      : this.findComment(repo, request.subject, request.id);
    if (found.comment.user?.login !== login)
      rejected('Must have admin rights to Repository.', 403, 'github_access');
    if (request.action === 'edit') {
      if (!request.body.trim()) rejected('Validation Failed: body is missing', 422);
      found.comment.body = request.body;
      return { ...found.comment };
    }
    found.list.splice(found.list.indexOf(found.comment), 1);
    return null;
  }
  talk(owner: string, name: string, number: number): Talk {
    const repo = this.repo(owner, name);
    const { login } = this.viewer;
    const pull = repo.pulls.find((item) => item.number === number);
    const said = pull ? (pull.discussion ?? []) : this.findIssue(repo, number).comments;
    const lines = pull?.comments ?? [];
    const mine = (subject: Subject, id: number) => {
      const given = repo.reactions?.get(`${subject}:${id}`);
      return {
        subject,
        id,
        contents: reactions
          .map(({ content }) => content)
          .filter((content) => given?.get(content)?.has(login)),
      };
    };
    return {
      reactions: [
        mine('issue', number),
        ...said.map(({ id }) => mine('issue_comment', id)),
        ...lines.map(({ id }) => mine('pull_comment', id)),
        ...(pull?.reviews ?? []).map(({ id }) => ({
          ...mine('review', id),
          counts: this.reactionCounts(repo, 'review', id),
        })),
      ].filter((item) => item.contents.length || 'counts' in item),
      threads: lines
        .filter((item) => !item.in_reply_to_id)
        .map(({ id }) => ({
          id: `thread-${id}`,
          comments: lines
            .filter((item) => item.id === id || item.in_reply_to_id === id)
            .map((item) => item.id),
          resolved: !!repo.resolved?.has(id),
          resolvedBy: repo.resolved?.get(id) ?? null,
          canChange: true,
        })),
    };
  }

  hasTag(owner: string, name: string, tag: string) {
    if (!validTag(tag)) fail('Enter a valid tag name.', 'invalid_request');
    return !!this.repo(owner, name).tags?.has(tag);
  }
  writeRelease(owner: string, name: string, request: ReleaseAction) {
    const repo = this.repo(owner, name);
    const releases = (repo.releases ??= []);
    if (request.action === 'notes') {
      // Like GitHub: merged pull requests, compared against the latest release.
      const previous = releases.find(
        (item) => !item.draft && !item.prerelease && item.tag_name !== request.tag,
      )?.tag_name;
      const web = `https://github.com/${repo.key}`;
      const changelog = previous
        ? `**Full Changelog**: ${web}/compare/${previous}...${request.tag}`
        : `**Full Changelog**: ${web}/commits/${request.tag}`;
      let items = repo.pulls
        .filter((pull) => pull.merged)
        .map((pull) => `* ${pull.title} by @${pull.user} in ${web}/pull/${pull.number}`);
      // Like the desktop app: the commits since then when no pull request was merged.
      const head =
        repo.tags?.get(request.tag) ?? repo.refs.get(request.target ?? repo.defaultBranch);
      const base = previous && repo.tags?.get(previous);
      if (!items.length && head && base) {
        const commits = this.store
          .only(head, base)
          .map((oid) => this.store.get(oid))
          .sort((a, b) => a.date - b.date);
        items = commits
          .slice(0, 300)
          .filter((commit) => commit.parents.length <= 1 && commit.message.trim())
          .map((commit) => `* ${commit.message.trim().split('\n')[0]} (${commit.oid.slice(0, 7)})`);
        const more = commits.length - 300;
        if (more > 0) items.push(`* …and ${more} more commit${more === 1 ? '' : 's'}`);
      }
      return {
        name: request.tag,
        body: items.length ? `## What's Changed\n${items.join('\n')}\n\n${changelog}` : changelog,
      };
    }
    if (request.action === 'delete_draft') {
      const index = releases.findIndex((item) => item.id === request.id);
      if (index < 0) rejected('Not Found', 404);
      if (!releases[index].draft)
        fail('This release has been published. Delete it on GitHub.', 'invalid_request');
      releases.splice(index, 1);
      return null;
    }
    const { release: text } = request;
    const existing =
      request.action === 'edit'
        ? (releases.find((item) => item.id === request.id) ?? rejected('Not Found', 404))
        : null;
    if (releases.some((item) => item !== existing && !item.draft && item.tag_name === text.tag))
      rejected('Validation Failed: already_exists', 422);
    if (!text.draft && !repo.tags?.has(text.tag)) {
      if (!text.target)
        fail(`GitHub does not have the tag ${text.tag}. Push it first.`, 'invalid_request');
      const oid =
        repo.refs.get(text.target!) ??
        rejected('Validation Failed: target_commitish is invalid', 422);
      (repo.tags ??= new Map()).set(text.tag, oid!);
    }
    const now = new Date().toISOString();
    const release: Release = {
      id: existing?.id ?? this.nextId++,
      tag_name: text.tag,
      target_commitish: text.target ?? existing?.target_commitish ?? repo.defaultBranch,
      name: text.name,
      body: text.body,
      draft: text.draft,
      prerelease: text.prerelease,
      html_url: `https://github.com/${repo.key}/releases/tag/${text.tag}`,
      created_at: existing?.created_at ?? now,
      published_at: text.draft ? null : (existing?.published_at ?? now),
      author: existing?.author ?? sampleUser(this.viewer.login),
      assets: existing?.assets ?? [],
    };
    if (existing) Object.assign(existing, release);
    else releases.unshift(release);
    return structuredClone(release);
  }

  searchIssues(owner: string, name: string, filter: IssueFilter, page: number) {
    const repo = this.repo(owner, name);
    this.closeFromCommits(repo);
    const words = filter.text.toLowerCase().split(/\s+/).filter(Boolean);
    const assignee = filter.assignee === '@me' ? this.viewer.login : filter.assignee;
    const items = (repo.issues ?? [])
      .filter(
        (issue) =>
          issue.state === (filter.closed ? 'closed' : 'open') &&
          (!filter.label || issue.labels.includes(filter.label)) &&
          (!assignee || issue.assignees?.includes(assignee)) &&
          words.every((word) => `${issue.title}\n${issue.body}`.toLowerCase().includes(word)),
      )
      .sort((a, b) => b.updated - a.updated)
      .map((issue) => this.issue(repo, issue));
    return { total_count: items.length, items: page > 1 ? [] : items };
  }
  searchPulls(owner: string, name: string, filter: PullFilter, page: number) {
    const repo = this.repo(owner, name);
    const me = this.viewer.login;
    const words = filter.text.toLowerCase().split(/\s+/).filter(Boolean);
    const items = repo.pulls
      .filter(
        (pull) =>
          pull.state === (filter.closed ? 'closed' : 'open') &&
          (filter.who !== 'mine' || pull.user === me) &&
          (filter.who !== 'review' || pull.reviewers?.includes(me)) &&
          words.every((word) => `${pull.title}\n${pull.body}`.toLowerCase().includes(word)),
      )
      .sort((a, b) => b.updated - a.updated)
      .map((pull): FoundPull => {
        const { head: _head, merged_at, ...found } = this.summary(repo, pull);
        return { ...found, pull_request: { merged_at } };
      });
    return { total_count: items.length, items: page > 1 ? [] : items };
  }
  /** Every sandbox run counts as started by the signed-in account. */
  startedRuns(owner: string, name: string): StartedRun[] {
    const repo = this.repo(owner, name);
    return (repo.runs ?? []).map((run) => {
      this.settle(run);
      return {
        id: run.id,
        attempt: run.attempt ?? 1,
        name: run.name,
        title: run.title,
        branch: run.branch,
        event: run.event,
        pulls: repo.pulls.filter((pull) => pull.head === run.branch).map((pull) => pull.number),
        ...runState(run),
      };
    });
  }
  alerts(): Alerts {
    const open = [...this.repos.values()].flatMap((repo) =>
      repo.pulls
        .filter((pull) => pull.state === 'open')
        .map((pull) => ({
          pull,
          failed: (repo.checks?.get(repo.refs.get(pull.head) ?? '') ?? []).some(
            (check) => check.state === 'failure',
          ),
          alert: { repo: repo.key, number: pull.number, title: pull.title },
        })),
    );
    const { login } = this.viewer;
    return {
      reviews: open.filter(({ pull }) => pull.reviewers?.includes(login)).map((x) => x.alert),
      failing: open.filter(({ pull, failed }) => pull.user === login && failed).map((x) => x.alert),
    };
  }

  /** Open security alerts, or why each kind is unavailable, as GitHub reports them. */
  security(owner: string, name: string): Security {
    const repo = this.repo(owner, name);
    return structuredClone(
      repo.security ?? {
        dependabot: {
          alerts: [],
          unavailable: 'Dependabot alerts are disabled for this repository.',
          complete: true,
        },
        code_scanning: {
          alerts: [],
          unavailable: 'Not set up, or this account cannot see these alerts.',
          complete: true,
        },
      },
    );
  }

  /** The bell's lists, from the same sample pull requests and issues. */
  inbox(): Inbox {
    const { login } = this.viewer;
    const repos = [...this.repos.values()];
    const item = (
      repo: ServerRepo,
      number: number,
      title: string,
      pull: boolean,
      user: string,
      updated: number,
    ): InboxItem => ({
      repo: repo.key,
      number,
      title,
      pull,
      updated: new Date(updated).toISOString(),
      author: user,
    });
    const pulls = repos.flatMap((repo) =>
      repo.pulls
        .filter((pull) => pull.state === 'open')
        .map((pull) => ({
          repo,
          pull,
          item: item(repo, pull.number, pull.title, true, pull.user, pull.updated),
        })),
    );
    const issues = repos.flatMap((repo) =>
      (repo.issues ?? [])
        .filter((issue) => issue.state === 'open')
        .map((issue) => ({
          issue,
          item: item(repo, issue.number, issue.title, false, issue.user, issue.updated),
        })),
    );
    const alerts = this.alerts();
    const failing = new Set(alerts.failing.map((alert) => `${alert.repo}#${alert.number}`));
    const mentions = (text: string) => text.includes(`@${login}`);
    return {
      reviews: pulls.filter(({ pull }) => pull.reviewers?.includes(login)).map((x) => x.item),
      failing: pulls
        .filter((x) => failing.has(`${x.repo.key}#${x.pull.number}`))
        .map((x) => x.item),
      changes: pulls
        .filter(
          ({ pull }) => pull.user === login && pull.reviews.at(-1)?.state === 'CHANGES_REQUESTED',
        )
        .map((x) => x.item),
      mentions: [
        ...pulls.filter(({ pull }) => mentions(pull.body)).map((x) => x.item),
        ...issues.filter(({ issue }) => mentions(issue.body)).map((x) => x.item),
      ],
      assigned: issues.filter(({ issue }) => issue.assignees?.includes(login)).map((x) => x.item),
    };
  }
  /** Commits on the base branch that the head commit lacks. */
  behind(owner: string, name: string, base: string, head: string) {
    const repo = this.repo(owner, name);
    const tip = repo.refs.get(base) ?? rejected('Not Found', 404);
    if (!this.store.commits.has(head)) rejected('Not Found', 404);
    return this.store.only(tip, head).length;
  }

  private findRun(repo: ServerRepo, id?: number | null) {
    return repo.runs?.find((run) => run.id === id) ?? rejected('Not Found', 404);
  }
  /** Finish a re-run whose time is up: the second attempt passes. */
  private settle(run: SandboxRun) {
    if (!run.rerun || Date.now() < run.rerun.until) return;
    for (const job of run.jobs)
      if (run.rerun.jobs.has(job.id)) {
        finish(job, 'success');
        job.log = passingLog(job.name);
      }
    run.rerun = undefined;
  }
  writeRun(owner: string, name: string, request: RunAction) {
    const repo = this.repo(owner, name);
    if (request.action === 'dispatch') return this.dispatch(repo, request);
    const run =
      request.action === 'rerun_job'
        ? (repo.runs?.find((item) => item.jobs.some((job) => job.id === request.job)) ??
          rejected('Not Found', 404))
        : this.findRun(repo, request.run);
    this.settle(run);
    const running = runState(run).status !== 'completed';
    if (request.action === 'cancel') {
      if (!running) rejected('Cannot cancel a workflow run that is completed', 409);
      for (const job of run.jobs) if (job.status !== 'completed') finish(job, 'cancelled');
      run.rerun = undefined;
      return null;
    }
    if (running) rejected('The workflow run is already running', 403);
    const again = run.jobs.filter((job) =>
      request.action === 'rerun'
        ? true
        : request.action === 'rerun_job'
          ? job.id === request.job
          : job.conclusion === 'failure',
    );
    for (const job of again) restart(job);
    run.attempt = (run.attempt ?? 1) + 1;
    run.rerun = { jobs: new Set(again.map((job) => job.id)), until: Date.now() + RERUN_TIME };
    return null;
  }
  workflowFile(owner: string, name: string, file: string, branch: string): string | null {
    const repo = this.repo(owner, name);
    if (!repo.refs.has(branch)) return null;
    return repo.workflows?.find((item) => item.path === file)?.text ?? null;
  }
  private dispatch(repo: ServerRepo, request: Extract<RunAction, { action: 'dispatch' }>) {
    const workflow =
      repo.workflows?.find((item) => item.id === request.workflow) ?? rejected('Not Found', 404);
    const sha =
      repo.refs.get(request.branch) ?? rejected(`No ref found for: ${request.branch}`, 422);
    const inputs = workflowInputs(workflow.text);
    if (!inputs) rejected("Workflow does not have 'workflow_dispatch' trigger", 422);
    const missing = inputs!.find((input) => input.required && !request.inputs[input.name]);
    if (missing) rejected(`Required input '${missing.name}' not provided`, 422);
    const unknown = Object.keys(request.inputs).find(
      (key) => !inputs!.some((input) => input.name === key),
    );
    if (unknown) rejected(`Unexpected inputs provided: ["${unknown}"]`, 422);
    const runs = (repo.runs ??= []);
    const id = Math.max(20_000_000_000, ...runs.map((run) => run.id)) + 1;
    const job = Math.max(0, ...runs.flatMap((run) => run.jobs.map((item) => item.id))) + 1;
    const started: SandboxRun['jobs'][number] = {
      id: job,
      name: 'run',
      status: 'in_progress',
      conclusion: null,
      log: '',
    };
    restart(started);
    runs.push({
      id,
      name: workflow.name,
      title: workflow.name,
      number: runs.filter((run) => run.name === workflow.name).length + 1,
      event: 'workflow_dispatch',
      branch: request.branch,
      sha,
      created: Date.now(),
      jobs: [started],
      rerun: { jobs: new Set([job]), until: Date.now() + RERUN_TIME },
    });
    return null;
  }
  jobLog(owner: string, name: string, id: number): JobLog {
    const job = this.repo(owner, name)
      .runs?.flatMap((run) => run.jobs)
      .find((item) => item.id === id);
    if (!job || job.status !== 'completed')
      return fail('This job has no log yet. Try again when it has finished.', 'github_log');
    return { text: job.log, truncated: false };
  }

  checks(owner: string, name: string, sha: string): Check[] {
    if (!/^[0-9a-f]{40}$/.test(sha)) fail('Expected a full commit object ID', 'invalid_oid');
    const repo = this.repo(owner, name);
    const run = repo.runs?.find((run) => run.sha === sha);
    if (run) this.settle(run);
    return (repo.checks?.get(sha) ?? []).map((check) => {
      const job = run?.jobs.find((job) => job.name === check.name);
      if (!job) return check;
      return {
        ...check,
        state: progressState(job),
        url: `https://github.com/${repo.key}/actions/runs/${run!.id}/job/${job.id}`,
        started_at: job.started_at,
        completed_at: job.completed_at,
      };
    });
  }
  branchPull(owner: string, name: string, branch: string) {
    const repo = this.repo(owner, name);
    const pull = repo.pulls.find((pull) => pull.state === 'open' && pull.head === branch);
    return pull ? this.summary(repo, pull) : null;
  }

  createRepository(name: string, description: string, isPrivate: boolean): CreatedRepository {
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(name) || /^\.\.?$/.test(name))
      fail('Use letters, numbers, dots, hyphens and underscores for the name.', 'invalid_request');
    const key = `${this.viewer.login}/${name}`;
    if (this.repos.has(key))
      rejected('Repository creation failed.: name already exists on this account', 422);
    this.repos.set(key, {
      key,
      url: `https://github.com/${key}.git`,
      private: isPrivate,
      description,
      defaultBranch: 'main',
      refs: new Map(),
      pulls: [],
      nextNumber: 1,
    });
    return {
      fullName: key,
      cloneUrl: `https://github.com/${key}.git`,
      htmlUrl: `https://github.com/${key}`,
    };
  }

  /** The files the viewer marked as viewed; the sandbox never changes them behind it. */
  viewedFiles(owner: string, name: string, number: number) {
    const pull =
      this.repo(owner, name).pulls.find((item) => item.number === number) ??
      rejected('Not Found', 404);
    return { viewed: [...(pull.viewed ?? [])], dismissed: [], complete: true };
  }

  write(owner: string, name: string, request: PullAction) {
    const repo = this.repo(owner, name);
    const now = Date.now();
    if (request.action === 'create') {
      const head =
        repo.refs.get(request.head) ??
        rejected(
          `Validation Failed: head ${request.head} was not found on GitHub. Push it first`,
          422,
        );
      const base =
        repo.refs.get(request.base) ?? rejected('Validation Failed: base branch not found', 422);
      if (this.store.isAncestor(head!, base!))
        rejected(`Validation Failed: No commits between ${request.base} and ${request.head}`, 422);
      if (repo.pulls.some((pull) => pull.state === 'open' && pull.head === request.head))
        rejected(
          `Validation Failed: A pull request already exists for ${owner}:${request.head}.`,
          422,
        );
      const pull: SandboxPull = {
        number: repo.nextNumber++,
        title: request.title,
        body: request.body,
        head: request.head,
        base: request.base,
        draft: request.draft,
        user: this.viewer.login,
        state: 'open',
        merged: false,
        updated: now,
        reviews: [],
      };
      repo.pulls.push(pull);
      return this.summary(repo, pull);
    }
    const pull = this.pull(repo, request.number);
    if (request.action === 'edit') {
      if (!request.title.trim()) rejected('Validation Failed: title is missing', 422);
      Object.assign(pull, { title: request.title.trim(), body: request.body, updated: now });
      return this.summary(repo, pull);
    }
    if (request.action === 'reopen') {
      if (pull.merged) rejected('Validation Failed: a merged pull request cannot be reopened', 422);
      this.tips(repo, pull);
      Object.assign(pull, { state: 'open', updated: now });
      return this.summary(repo, pull);
    }
    if (pull.state !== 'open') rejected('Pull Request is not open', 422);
    if (request.action === 'close') {
      Object.assign(pull, { state: 'closed', updated: now });
      return this.summary(repo, pull);
    }
    if (request.action === 'draft') {
      Object.assign(pull, { draft: request.draft, updated: now });
      return { pullRequest: { isDraft: pull.draft } };
    }
    if (request.action === 'viewed') {
      if (!this.files(repo, pull).some((file) => file.filename === request.path))
        rejected('Could not resolve to a file in the pull request', 422);
      const others = (pull.viewed ?? []).filter((path) => path !== request.path);
      pull.viewed = request.viewed ? [...others, request.path] : others;
      return { pullRequest: { id: `PR_${pull.number}` } };
    }
    if (request.action === 'auto_merge') {
      if (request.enable) {
        if (pull.draft) rejected('Pull request is in draft state', 422);
        if (this.tips(repo, pull).head !== request.sha)
          rejected('Head branch was modified. Review and try again', 409, 'github_rejected');
      }
      pull.autoMerge = request.enable ? request.method : undefined;
      pull.updated = now;
      return { pullRequest: { autoMergeRequest: pull.autoMerge ? {} : null } };
    }
    if (request.action === 'reviewer') {
      if (request.login === pull.user)
        rejected('Review cannot be requested from pull request author', 422);
      const others = (pull.reviewers ?? []).filter((login) => login !== request.login);
      pull.reviewers = request.remove ? others : [...others, request.login];
      return this.summary(repo, pull);
    }
    if (request.action === 'comment') {
      if (!request.body.trim()) rejected('Validation Failed: body is missing', 422);
      const comments = (pull.comments ??= []);
      const parent = request.replyTo
        ? (comments.find((comment) => comment.id === request.replyTo) ?? rejected('Not Found', 404))
        : null;
      if (!parent) {
        const { head } = this.tips(repo, pull);
        if (request.sha !== head)
          rejected('Validation Failed: commit_id is not part of the pull request', 422);
        const file = this.files(repo, pull).find((item) => item.filename === request.path);
        if (!file || !request.line || !['LEFT', 'RIGHT'].includes(request.side ?? ''))
          rejected('Validation Failed: line could not be resolved', 422);
      }
      const comment: PullRequestComment = {
        id: this.nextId++,
        body: request.body,
        path: parent?.path ?? request.path!,
        line: parent?.line ?? request.line!,
        side: parent?.side ?? request.side!,
        ...(parent ? { in_reply_to_id: parent.id } : {}),
        user: sampleUser(this.viewer.login),
        created_at: new Date(now).toISOString(),
      };
      comments.push(comment);
      pull.updated = now;
      return { ...comment };
    }
    if (request.action === 'review') {
      if (pull.user === this.viewer.login && request.event !== 'COMMENT')
        rejected(
          `Unprocessable Entity: Can not ${request.event === 'APPROVE' ? 'approve' : 'request changes on'} your own pull request`,
          422,
        );
      // All of a review's comments are accepted, or none of them.
      const { head } = this.tips(repo, pull);
      const files = request.comments?.length ? this.files(repo, pull) : [];
      for (const item of request.comments ?? [])
        if (request.sha !== head || !files.some((file) => file.filename === item.path))
          rejected('Unprocessable Entity: Line could not be resolved', 422);
      for (const item of request.comments ?? [])
        (pull.comments ??= []).push({
          ...item,
          id: this.nextId++,
          user: sampleUser(this.viewer.login),
          created_at: new Date(now).toISOString(),
        });
      const review: PullRequestReview = {
        id: this.nextId++,
        user: sampleUser(this.viewer.login),
        body: request.body,
        state: {
          APPROVE: 'APPROVED',
          COMMENT: 'COMMENTED',
          REQUEST_CHANGES: 'CHANGES_REQUESTED',
        }[request.event],
        submitted_at: new Date(now).toISOString(),
      };
      pull.reviews.push(review);
      // A review answers the request for one.
      pull.reviewers = pull.reviewers?.filter((login) => login !== this.viewer.login);
      pull.updated = now;
      return { ...review };
    }
    if (request.action === 'update_branch') {
      const { head, base } = this.tips(repo, pull);
      if (head !== request.sha)
        rejected('expected_head_sha does not match the pull request head', 422);
      if (this.store.isAncestor(base, head))
        rejected('There are no new commits on the base branch.', 422);
      const preview = this.preview(repo, pull);
      if (preview.conflicts.size) rejected('merge conflict between base and head', 422);
      const tip = this.store.create(
        preview.tree,
        `Merge branch '${pull.base}' into ${pull.head}`,
        [head, base],
        this.viewer,
      );
      repo.refs.set(pull.head, tip);
      pull.updated = now;
      return {
        message: 'Updating pull request branch.',
        url: `https://github.com/${repo.key}/pull/${pull.number}`,
      };
    }
    // Merge: refuse a moved head, drafts and conflicts the way GitHub does.
    const preview = this.preview(repo, pull);
    if (preview.head !== request.sha)
      rejected('Head branch was modified. Review and try the merge again', 409, 'github_rejected');
    if (pull.draft || preview.conflicts.size)
      rejected('Pull Request is not mergeable', 405, 'github_rejected');
    const author = this.viewer;
    let tip: string;
    if (request.method === 'merge') {
      tip = this.store.create(
        preview.tree,
        `Merge pull request #${pull.number} from ${owner}/${pull.head}\n\n${pull.title}`,
        [preview.base, preview.head],
        author,
      );
    } else if (request.method === 'squash') {
      tip = this.store.create(
        preview.tree,
        `${pull.title} (#${pull.number})`,
        [preview.base],
        author,
      );
    } else {
      tip = preview.base;
      const commits = this.store
        .only(preview.head, preview.base)
        .map((oid) => this.store.get(oid))
        .filter((commit) => commit.parents.length <= 1)
        .sort((a, b) => a.date - b.date);
      for (const commit of commits) {
        const parent = commit.parents[0] ? this.store.get(commit.parents[0]).tree : {};
        const picked = mergeTrees(parent, this.store.get(tip).tree, commit.tree, {
          ours: 'base',
          theirs: 'pick',
        });
        if (picked.conflicts.size)
          rejected('This branch cannot be rebased due to conflicts', 405, 'github_rejected');
        tip = this.store.create(picked.tree, commit.message, [tip], {
          name: commit.author,
          email: commit.email,
        });
      }
    }
    repo.refs.set(pull.base, tip);
    pull.state = 'closed';
    pull.merged = true;
    pull.tips = { head: preview.head, base: preview.base };
    pull.updated = now;
    return { merged: true, sha: tip, message: 'Pull Request successfully merged' };
  }
}
