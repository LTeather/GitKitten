import { describe, expect, it } from 'vitest';
import {
  branchIssue,
  issueBranch,
  withClosing,
  withoutClosing,
  jobDuration,
  labelNames,
  logLines,
  onlyIssues,
  progressLabel,
  progressState,
  type Issue,
} from './issues';

const issue = (extra: Partial<Issue>): Issue => ({
  number: 12,
  title: 'Gate',
  html_url: '',
  body: null,
  state: 'open',
  user: null,
  labels: [],
  comments: 0,
  updated_at: '',
  ...extra,
});

describe('issues', () => {
  it('leaves out pull requests and reads both label shapes', () => {
    const list = [issue({}), issue({ number: 13, pull_request: {} })];
    expect(onlyIssues(list).map((item) => item.number)).toEqual([12]);
    expect(labelNames(issue({ labels: ['bug', { name: 'gates' }, {}] }))).toEqual(['bug', 'gates']);
  });
  it('suggests valid branch names', () => {
    expect(issueBranch({ number: 12, title: 'Café gates: B7 is *stuck*!' })).toBe(
      '12-cafe-gates-b7-is-stuck',
    );
    expect(issueBranch({ number: 3, title: '門' })).toBe('issue-3');
    expect(issueBranch({ number: 3, title: 'word '.repeat(30) })).toMatch(/^3-[a-z-]{1,50}$/);
    expect(issueBranch({ number: 3, title: 'word '.repeat(30) })).not.toMatch(/-$/);
  });
  it('finds the issue a branch was named after', () => {
    expect(branchIssue(issueBranch({ number: 12, title: 'Gate' }))).toBe(12);
    expect(branchIssue('feature/34-dark-mode')).toBe(34);
    expect(branchIssue('issue-5')).toBe(5);
    expect(branchIssue('56')).toBe(56);
    for (const name of ['main', 'v2-release', 'fix-12', '0-zero', 'release/2026.1'])
      expect(branchIssue(name)).toBeNull();
  });
  it('adds and removes one closing line', () => {
    expect(withClosing('', 4)).toBe('Closes #4');
    expect(withClosing('## Why\n', 4)).toBe('## Why\n\nCloses #4');
    expect(withClosing('Closes #4', 4)).toBe('Closes #4');
    expect(withoutClosing('## Why\n\nCloses #4', 4)).toBe('## Why');
  });
});

describe('workflow runs', () => {
  it('reduces status and conclusion to one state', () => {
    const state = (status: string, conclusion: string | null) => [
      progressState({ status, conclusion }),
      progressLabel({ status, conclusion }),
    ];
    expect(state('queued', null)).toEqual(['pending', 'Queued']);
    expect(state('in_progress', null)).toEqual(['pending', 'In progress']);
    expect(state('completed', 'success')).toEqual(['success', 'Passed']);
    expect(state('completed', 'cancelled')).toEqual(['skipped', 'Cancelled']);
    expect(state('completed', 'timed_out')).toEqual(['failure', 'Timed out']);
    expect(state('completed', 'failure')).toEqual(['failure', 'Failed']);
  });
  it('says how long a job took', () => {
    const took = (completed_at: string | null) =>
      jobDuration({ started_at: '2026-12-06T10:00:00Z', completed_at });
    expect(took('2026-12-06T10:00:42Z')).toBe('42s');
    expect(took('2026-12-06T10:01:20Z')).toBe('1m 20s');
    expect(took('2026-12-06T12:05:00Z')).toBe('2h 5m');
    expect(took(null)).toBe('');
    // A running job counts up to now.
    const start = { started_at: '2026-12-06T10:00:00Z', completed_at: null };
    expect(jobDuration(start, Date.parse('2026-12-06T10:00:07Z'))).toBe('7s');
    expect(jobDuration({ started_at: null }, Date.now())).toBe('');
    // Skipped jobs can end before they start.
    expect(took('2026-12-06T09:59:59Z')).toBe('');
  });
  it('keeps the colours and styles tools print, as GitHub shows them', () => {
    const [line] = logLines(
      '\u001b[1;32mok\u001b[22m \u001b[38;5;208mhot\u001b[38;2;1;2;3mrgb\u001b[0m\u001b[2Kend',
    );
    expect(line.text).toBe('ok hotrgbend');
    expect(line.spans).toEqual([
      { text: 'ok', bold: true, fg: 2 },
      { text: ' ', fg: 2 },
      { text: 'hot', fg: '#ff8700' },
      { text: 'rgb', fg: '#010203' },
      { text: 'end' },
    ]);
    expect(logLines('##[command]npm test\n##[notice]Note\n##[debug]x\n##[section]y')).toEqual([
      { text: 'npm test', kind: 'command' },
      { text: 'Note', kind: 'notice' },
      { text: 'x', kind: 'debug' },
      { text: 'y', kind: 'plain' },
    ]);
  });
  it('cleans job logs and marks errors', () => {
    const log = [
      '2026-12-06T10:00:00.1234567Z ##[group]Run npm test',
      '2026-12-06T10:00:00.2Z \u001b[31mred\u001b[0m text',
      '2026-12-06T10:00:01.0Z ##[endgroup]',
      '2026-12-06T10:00:02.0Z   indented',
      '2026-12-06T10:00:03.0Z ##[error]Process completed with exit code 1.',
      '',
    ].join('\r\n');
    expect(logLines(log)).toEqual([
      { text: 'Run npm test', kind: 'group' },
      {
        text: 'red text',
        kind: 'plain',
        spans: [{ text: 'red', fg: 1 }, { text: ' text' }],
      },
      { text: '  indented', kind: 'plain' },
      { text: 'Process completed with exit code 1.', kind: 'error' },
    ]);
  });
});
