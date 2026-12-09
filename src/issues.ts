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
  run_started_at?: string | null;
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
  steps?: WorkflowStep[];
}
export interface WorkflowStep extends Progress {
  name: string;
  number: number;
  started_at?: string | null;
  completed_at?: string | null;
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
/**
 * How long a job took, or with `now`, how long one still running has taken so far.
 * Empty before it starts.
 */
export function jobDuration(
  job: Pick<WorkflowJob, 'started_at' | 'completed_at'>,
  now?: number,
): string {
  const end = job.completed_at ? Date.parse(job.completed_at) : (now ?? NaN);
  const time = end - Date.parse(job.started_at ?? '');
  if (!(time >= 0)) return '';
  const seconds = Math.round(time / 1000);
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

export interface LogStyle {
  /** 0–15 for the terminal's named colours, which follow the theme; otherwise a hex colour. */
  fg?: number | string;
  bg?: number | string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
}
/** Part of a log line in one style, from the colour codes the tools printed. */
export interface LogSpan extends LogStyle {
  text: string;
}
export interface LogLine {
  /** The line without its colour codes, for searching and copying. */
  text: string;
  kind: 'plain' | 'group' | 'error' | 'warning' | 'notice' | 'debug' | 'command';
  /** Present when the line has colours or other styling. */
  spans?: LogSpan[];
}
const MARKERS = new Set(['group', 'error', 'warning', 'notice', 'debug', 'command']);

/** One of xterm's 256 colours: 0–15 stay named, the rest become hex. */
function colour256(n: number): number | string | undefined {
  if (!(n >= 0 && n <= 255)) return undefined;
  if (n < 16) return n;
  const hex = (value: number) => value.toString(16).padStart(2, '0');
  if (n >= 232) {
    const grey = 8 + (n - 232) * 10;
    return `#${hex(grey)}${hex(grey)}${hex(grey)}`;
  }
  const cube = [0, 95, 135, 175, 215, 255];
  const index = n - 16;
  return `#${hex(cube[Math.floor(index / 36)])}${hex(cube[Math.floor(index / 6) % 6])}${hex(cube[index % 6])}`;
}
function rgb(r: number, g: number, b: number): string | undefined {
  if (![r, g, b].every((value) => value >= 0 && value <= 255)) return undefined;
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

/** Apply one SGR (`ESC[…m`) sequence's codes to the current style. */
function applyCodes(style: LogStyle, codes: number[]): LogStyle {
  const next = { ...style };
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if (code === 0) for (const key of Object.keys(next)) delete next[key as keyof LogStyle];
    else if (code === 1) next.bold = true;
    else if (code === 2) next.dim = true;
    else if (code === 3) next.italic = true;
    else if (code === 4) next.underline = true;
    else if (code === 22) {
      delete next.bold;
      delete next.dim;
    } else if (code === 23) delete next.italic;
    else if (code === 24) delete next.underline;
    else if (code >= 30 && code <= 37) next.fg = code - 30;
    else if (code >= 90 && code <= 97) next.fg = code - 90 + 8;
    else if (code === 39) delete next.fg;
    else if (code >= 40 && code <= 47) next.bg = code - 40;
    else if (code >= 100 && code <= 107) next.bg = code - 100 + 8;
    else if (code === 49) delete next.bg;
    else if (code === 38 || code === 48) {
      const key = code === 38 ? 'fg' : 'bg';
      let colour: number | string | undefined;
      if (codes[i + 1] === 5) {
        colour = colour256(codes[i + 2]);
        i += 2;
      } else if (codes[i + 1] === 2) {
        colour = rgb(codes[i + 2], codes[i + 3], codes[i + 4]);
        i += 4;
      }
      if (colour === undefined) delete next[key];
      else next[key] = colour;
    }
  }
  return next;
}

/** A line's text split where its colour codes change the style. */
function styledSpans(line: string): { text: string; spans?: LogSpan[] } {
  // eslint-disable-next-line no-control-regex
  const escape = /\u001b\[([0-9;?]*)([A-Za-z])/g;
  const spans: LogSpan[] = [];
  let style: LogStyle = {};
  let last = 0;
  let styled = false;
  const push = (text: string) => {
    if (!text) return;
    if (Object.keys(style).length) styled = true;
    spans.push({ ...style, text });
  };
  for (const match of line.matchAll(escape)) {
    push(line.slice(last, match.index));
    last = match.index + match[0].length;
    // Only colour and text styles; cursor movement and the like are dropped.
    if (match[2] !== 'm') continue;
    const codes = match[1] === '' ? [0] : match[1].split(';').map((code) => Number(code || 0));
    style = applyCodes(style, codes);
  }
  push(line.slice(last));
  const text = spans.map((span) => span.text).join('');
  return styled ? { text, spans } : { text };
}

/** A job log without timestamps or GitHub's `##[…]` markers, keeping the tools' colours. */
export function logLines(text: string): LogLine[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  const result: LogLine[] = [];
  for (const line of lines) {
    const bare = line.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '');
    const marker = /^##\[(\w+)\](.*)$/.exec(bare);
    if (marker?.[1] === 'endgroup') continue;
    const kind = marker && MARKERS.has(marker[1]) ? (marker[1] as LogLine['kind']) : 'plain';
    result.push({ ...styledSpans(marker ? marker[2] : bare), kind });
  }
  return result;
}
