// GitHub Issues and Actions: the REST shapes GitKitten reads, the writes it can
// send, and how both are shown.
import type { ReactionCounts } from './comments';
import type { Check, GitHubUser } from './github';

export interface Issue {
  number: number;
  title: string;
  html_url: string;
  body: string | null;
  state: 'open' | 'closed';
  state_reason?: string | null;
  user: GitHubUser | null;
  labels: ({ name?: string; color?: string | null } | string)[];
  assignees?: { login: string; avatar_url?: string | null }[] | null;
  comments: number;
  updated_at: string;
  reactions?: ReactionCounts;
  /** Present on pull requests, which GitHub lists as issues too. */
  pull_request?: unknown;
}
export interface IssueComment {
  id: number;
  body: string;
  user: GitHubUser | null;
  created_at: string;
  reactions?: ReactionCounts;
}
export type IssueAction =
  | { action: 'create'; title: string; body: string }
  | { action: 'comment'; number: number; body: string }
  | { action: 'edit'; number: number; title: string; body: string }
  | { action: 'close'; number: number; reason: 'completed' | 'not_planned' }
  | { action: 'reopen'; number: number }
  | { action: 'label'; number: number; label: string; remove: boolean }
  | { action: 'assign'; number: number; login: string; remove: boolean };

export interface IssueFilter {
  text: string;
  label: string;
  /** A login, `@me`, or empty for anyone. */
  assignee: string;
  closed: boolean;
}

export const onlyIssues = (issues: Issue[]) => issues.filter((issue) => !issue.pull_request);
export const labelNames = (issue: Issue) =>
  issue.labels
    .map((label) => (typeof label === 'string' ? label : (label.name ?? '')))
    .filter(Boolean);

/** The colours GitHub sends with an issue's labels, by name. */
export const labelColors = (issue: Issue): Record<string, string> =>
  Object.fromEntries(
    issue.labels.flatMap((label) =>
      typeof label !== 'string' && label.name && label.color ? [[label.name, label.color]] : [],
    ),
  );

export const assigneeNames = (issue: Issue) =>
  (issue.assignees ?? []).map((person) => person.login);

/** A branch name that starts with the issue's number, as GitHub suggests. */
export function issueBranch(issue: Pick<Issue, 'number' | 'title'>): string {
  const words = issue.title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 50)
    .replace(/^-+|-+$/g, '');
  return words ? `${issue.number}-${words}` : `issue-${issue.number}`;
}

/**
 * The issue a branch was named after: `12-fix-login` as GitHub and GitKitten name
 * them, also below a folder such as `feature/12-fix-login`, or `issue-12`.
 */
export function branchIssue(branch: string): number | null {
  const name = branch.split('/').pop() ?? '';
  const found = /^(\d+)(?:-|$)/.exec(name) ?? /^issue-(\d+)(?:-|$)/i.exec(name);
  const number = found ? Number(found[1]) : 0;
  return number > 0 && number < 1e9 ? number : null;
}

/** `Closes #12` below the text, once. */
export function withClosing(text: string, number: number): string {
  const line = `Closes #${number}`;
  if (text.split('\n').some((item) => item.trim() === line)) return text;
  const before = text.trimEnd();
  return before ? `${before}\n\n${line}` : line;
}
/** The text without the `Closes #12` line `withClosing` added. */
export function withoutClosing(text: string, number: number): string {
  const line = `Closes #${number}`;
  return text
    .split('\n')
    .filter((item) => item.trim() !== line)
    .join('\n')
    .trimEnd();
}

interface Progress {
  status: string | null;
  conclusion: string | null;
}
export interface WorkflowRun extends Progress {
  id: number;
  name: string | null;
  display_title: string;
  run_number: number;
  event: string;
  head_branch: string | null;
  head_sha: string;
  html_url: string;
  created_at: string;
}
export interface WorkflowJob extends Progress {
  id: number;
  name: string;
  started_at?: string | null;
  completed_at?: string | null;
  steps?: ({ name: string; number: number } & Progress)[];
}
export interface JobLog {
  text: string;
  /** Only the end of a long log is kept. */
  truncated: boolean;
}
export type RunAction =
  | { action: 'rerun' | 'rerun_failed' | 'cancel'; run: number }
  | { action: 'rerun_job'; job: number }
  | { action: 'dispatch'; workflow: number; branch: string; inputs: Record<string, string> };

export function progressState({ status, conclusion }: Progress): Check['state'] {
  if (status !== 'completed') return 'pending';
  if (conclusion === 'success' || conclusion === 'neutral') return conclusion;
  return conclusion === 'skipped' || conclusion === 'cancelled' ? 'skipped' : 'failure';
}
export function progressLabel(item: Progress): string {
  if (item.status !== 'completed') return item.status === 'in_progress' ? 'In progress' : 'Queued';
  switch (item.conclusion) {
    case 'success':
      return 'Passed';
    case 'neutral':
      return 'Neutral';
    case 'skipped':
      return 'Skipped';
    case 'cancelled':
      return 'Cancelled';
    case 'timed_out':
      return 'Timed out';
    case 'action_required':
      return 'Needs approval';
    default:
      return 'Failed';
  }
}

/** How long a finished job took, such as `1m 20s`. */
export function jobDuration(job: Pick<WorkflowJob, 'started_at' | 'completed_at'>): string {
  const time = Date.parse(job.completed_at ?? '') - Date.parse(job.started_at ?? '');
  if (!(time >= 0)) return '';
  const seconds = Math.round(time / 1000);
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

export interface LogLine {
  text: string;
  kind: 'plain' | 'group' | 'error' | 'warning';
}
/** A job log without timestamps, colour codes or GitHub's `##[…]` markers. */
export function logLines(text: string): LogLine[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  const result: LogLine[] = [];
  for (const line of lines) {
    const clean = line
      .replace(/^﻿?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '')
      // eslint-disable-next-line no-control-regex
      .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '');
    const marker = /^##\[(\w+)\](.*)$/.exec(clean);
    if (marker?.[1] === 'endgroup') continue;
    const kind =
      marker && (marker[1] === 'group' || marker[1] === 'error' || marker[1] === 'warning')
        ? marker[1]
        : 'plain';
    result.push({ text: marker ? marker[2] : clean, kind });
  }
  return result;
}
