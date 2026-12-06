import { describe, expect, it } from 'vitest';
import {
  issueBranch,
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
      { text: 'red text', kind: 'plain' },
      { text: '  indented', kind: 'plain' },
      { text: 'Process completed with exit code 1.', kind: 'error' },
    ]);
  });
});
