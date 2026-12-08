import { afterEach, describe, expect, it, vi } from 'vitest';
import { onlyIssues, type Issue, type WorkflowJob, type WorkflowRun } from '../issues';
import { RERUN_TIME } from './github';
import { createSandbox } from './seed';

const [owner, name] = ['kitten', 'idle-airways'];
const open = () => {
  const { github, store } = createSandbox();
  const issues = (state = 'issues') =>
    (github.get(state, 1, owner, name) as Issue[]).map((issue) => issue.number);
  const runs = () =>
    (github.get('runs', 1, owner, name) as { workflow_runs: WorkflowRun[] }).workflow_runs;
  const jobs = (run: number) =>
    (github.get('run_jobs', 1, owner, name, run) as { jobs: WorkflowJob[] }).jobs;
  return { github, store, issues, runs, jobs, repo: github.repo(owner, name) };
};

afterEach(() => vi.useRealTimers());

describe('sandbox workflows', () => {
  it('starts a workflow that allows it, and checks its inputs', () => {
    vi.useFakeTimers();
    const { github, runs } = open();
    const start = (workflow: number, inputs: Record<string, string>, branch = 'main') =>
      github.writeRun(owner, name, { action: 'dispatch', workflow, branch, inputs });
    expect(() => start(1, {})).toThrow(/workflow_dispatch/);
    expect(() => start(2, {})).toThrow(/message/);
    expect(() => start(2, { message: 'Go', other: '1' })).toThrow(/other/);
    expect(() => start(2, { message: 'Go' }, 'nowhere')).toThrow(/nowhere/);
    start(2, { message: 'Go', airport: 'staging' });
    expect(runs()[0]).toMatchObject({ name: 'Deploy', status: 'in_progress', run_number: 1 });
    vi.advanceTimersByTime(RERUN_TIME);
    expect(runs()[0]).toMatchObject({ name: 'Deploy', conclusion: 'success' });
  });
});

describe('sandbox issues', () => {
  it('lists pull requests as issues, like GitHub', () => {
    const { github } = open();
    const all = github.get('issues', 1, owner, name) as Issue[];
    expect(all.map((issue) => issue.number).sort()).toEqual([11, 12, 13, 14, 15]);
    expect(onlyIssues(all).map((issue) => issue.number)).toEqual([12, 11]);
  });
  it('creates, comments on, closes and reopens issues', () => {
    const { github, issues } = open();
    const created = github.writeIssue(owner, name, {
      action: 'create',
      title: 'New gate',
      body: '',
    }) as Issue;
    expect(created.number).toBe(16);
    github.writeIssue(owner, name, { action: 'comment', number: 16, body: 'Soon' });
    expect(github.get('issue_comments', 1, owner, name, 16)).toMatchObject([{ body: 'Soon' }]);
    github.writeIssue(owner, name, { action: 'close', number: 16, reason: 'not_planned' });
    expect(github.get('issue', 1, owner, name, 16)).toMatchObject({
      state: 'closed',
      state_reason: 'not_planned',
      comments: 1,
    });
    github.writeIssue(owner, name, { action: 'reopen', number: 16 });
    expect(issues()).toContain(16);
  });
  it('closes an issue once its commit reaches the default branch', () => {
    const { github, store, repo, issues } = open();
    const tip = repo.refs.get('main')!;
    const fix = store.create(store.get(tip).tree, 'Redraw once\n\nCloses #12', [tip], {
      name: 'Kitten',
      email: 'kitten@example.com',
    });
    repo.refs.set('topic', fix);
    expect(issues()).toContain(12);
    repo.refs.set('main', fix);
    expect(issues()).not.toContain(12);
    expect(issues('issues_closed')).toContain(12);
    // The same commit does not close it again.
    github.writeIssue(owner, name, { action: 'reopen', number: 12 });
    expect(issues()).toContain(12);
  });
});

describe('sandbox workflow runs', () => {
  it('re-runs only the failed jobs, which then pass', () => {
    vi.useFakeTimers();
    const { github, runs, jobs } = open();
    const failed = runs().find((run) => run.conclusion === 'failure')!;
    const broken = jobs(failed.id).find((job) => job.conclusion === 'failure')!;
    expect(github.jobLog(owner, name, broken.id).text).toContain('##[error]');
    github.writeRun(owner, name, { action: 'rerun_failed', run: failed.id });
    expect(jobs(failed.id).map((job) => job.status)).toEqual(['in_progress', 'completed']);
    expect(() => github.jobLog(owner, name, broken.id)).toThrow();
    expect(() => github.writeRun(owner, name, { action: 'rerun', run: failed.id })).toThrow();
    const started = () => github.startedRuns(owner, name).find((run) => run.id === failed.id);
    expect(started()).toMatchObject({ attempt: 2, status: 'in_progress', pulls: [15] });
    vi.advanceTimersByTime(RERUN_TIME);
    expect(started()).toMatchObject({ attempt: 2, conclusion: 'success' });
    expect(runs().find((run) => run.id === failed.id)).toMatchObject({ conclusion: 'success' });
    expect(github.jobLog(owner, name, broken.id).text).not.toContain('##[error]');
  });
  it('cancels a running workflow', () => {
    const { github, runs } = open();
    const running = runs().find((run) => run.status !== 'completed')!;
    github.writeRun(owner, name, { action: 'cancel', run: running.id });
    expect(runs().find((run) => run.id === running.id)).toMatchObject({ conclusion: 'cancelled' });
    expect(() => github.writeRun(owner, name, { action: 'cancel', run: running.id })).toThrow();
  });
});

describe('sandbox pull request and issue management', () => {
  it('requests reviews, reports them as alerts, and answers them', () => {
    const { github } = open();
    expect(github.alerts().reviews.map((item) => item.number)).toEqual([14]);
    expect(github.alerts().failing.map((item) => item.number)).toEqual([15]);
    github.write(owner, name, { action: 'review', number: 14, event: 'APPROVE', body: '' });
    expect(github.alerts().reviews).toEqual([]);
    expect(() =>
      github.write(owner, name, {
        action: 'reviewer',
        number: 14,
        login: 'tabby-reviewer',
        remove: false,
      }),
    ).toThrow();
  });
  it('edits, readies, closes and reopens pull requests', () => {
    const { github } = open();
    const pull = () => github.get('pull', 1, owner, name, 13);
    github.write(owner, name, { action: 'draft', number: 13, draft: false });
    github.write(owner, name, { action: 'edit', number: 13, title: 'Night', body: 'Dark' });
    expect(pull()).toMatchObject({ draft: false, title: 'Night', body: 'Dark' });
    github.write(owner, name, { action: 'close', number: 13 });
    expect(github.get('pulls_closed', 1, owner, name)).toMatchObject([
      { number: 13, merged_at: null },
    ]);
    github.write(owner, name, { action: 'reopen', number: 13 });
    expect(pull()).toMatchObject({ state: 'open' });
  });
  it('finds pull requests by text, author and review request', () => {
    const { github } = open();
    const find = (filter: object) =>
      github
        .searchPulls(owner, name, { text: '', who: 'anyone', closed: false, ...filter }, 1)
        .items.map((pull) => pull.number);
    expect(find({ text: 'TEAL gates' })).toEqual([14]);
    expect(find({ who: 'review' })).toEqual([14]);
    expect(find({ who: 'mine' })).toEqual([15]);
    github.write(owner, name, { action: 'close', number: 13 });
    expect(find({ closed: true, text: 'night' })).toEqual([13]);
  });
  it('labels, assigns and finds issues', () => {
    const { github } = open();
    const find = (filter: object) =>
      github
        .searchIssues(
          owner,
          name,
          { text: '', label: '', assignee: '', closed: false, ...filter },
          1,
        )
        .items.map((issue) => issue.number);
    github.writeIssue(owner, name, { action: 'label', number: 11, label: 'board', remove: false });
    expect(find({ label: 'board' }).sort()).toEqual([11, 12]);
    expect(find({ assignee: '@me' })).toEqual([12]);
    github.writeIssue(owner, name, {
      action: 'assign',
      number: 11,
      login: 'calico-ops',
      remove: false,
    });
    expect(find({ assignee: 'calico-ops', text: 'GATE announce' })).toEqual([11]);
    expect(find({ text: 'closed', closed: true })).toEqual([9]);
  });
});
