import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CommentAction } from '../comments';
import type { PullRequest } from '../github';
import { onlyIssues, type Issue, type WorkflowJob, type WorkflowRun } from '../issues';
import type { Release, ReleaseAction, ReleaseText } from '../releases';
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

describe('sandbox conversations', () => {
  it('edits issues without changing whether they are open', () => {
    const { github, issues } = open();
    const before = issues();
    github.writeIssue(owner, name, { action: 'edit', number: 12, title: 'Renamed', body: 'New' });
    expect(issues().sort()).toEqual(before.sort());
    expect(github.get('issue', 1, owner, name, 12)).toMatchObject({
      title: 'Renamed',
      body: 'New',
    });
  });
  it('edits and deletes only your own comments', () => {
    const { github } = open();
    const write = (request: CommentAction) => github.writeComment(owner, name, request);
    const list = () =>
      github.get('issue_comments', 1, owner, name, 12) as { id: number; body: string }[];
    const others = list().length;
    const { id } = github.writeIssue(owner, name, {
      action: 'comment',
      number: 12,
      body: 'Hi',
    }) as {
      id: number;
    };
    write({ action: 'edit', subject: 'issue_comment', id, body: 'Hello' });
    expect(list().at(-1)!.body).toBe('Hello');
    write({ action: 'delete', subject: 'issue_comment', id });
    expect(list()).toHaveLength(others);
    expect(() => write({ action: 'delete', subject: 'issue_comment', id: 3 })).toThrow();
  });
  it('adds and takes back reactions', () => {
    const { github } = open();
    const react = (remove: boolean) =>
      github.writeComment(owner, name, {
        action: 'react',
        subject: 'issue',
        id: 12,
        content: 'heart',
        remove,
      });
    const count = () => (github.get('issue', 1, owner, name, 12) as Issue).reactions?.heart;
    const mine = () =>
      github.talk(owner, name, 12).reactions.find((item) => item.subject === 'issue');
    react(false);
    react(false);
    expect([count(), mine()?.contents]).toEqual([1, ['heart']]);
    react(true);
    expect([count(), mine()]).toEqual([0, undefined]);
  });
  it('sends a review with its line comments, and resolves their thread', () => {
    const { github } = open();
    const sha = (github.get('pull', 1, owner, name, 14) as PullRequest).head.sha!;
    const [{ filename }] = github.get('pull_files', 1, owner, name, 14) as { filename: string }[];
    const review = (path: string, commit = sha) =>
      github.write(owner, name, {
        action: 'review',
        number: 14,
        event: 'COMMENT',
        body: '',
        sha: commit,
        comments: [
          { path: filename, line: 1, side: 'RIGHT', body: 'One' },
          { path, line: 1, side: 'RIGHT', body: 'Two' },
        ],
      });
    const threads = () => github.talk(owner, name, 14).threads;
    const before = threads().length;
    // One wrong comment refuses them all.
    expect(() => review('nowhere.ts')).toThrow();
    expect(() => review(filename, 'old')).toThrow();
    expect(threads()).toHaveLength(before);
    review(filename);
    expect(threads()).toHaveLength(before + 2);
    const { id } = threads().at(-1)!;
    github.writeComment(owner, name, { action: 'resolve', thread: id, resolved: true });
    expect(threads().at(-1)).toMatchObject({ resolved: true });
  });
});

describe('sandbox releases', () => {
  const text = { name: 'Next', body: '', draft: false, prerelease: false };
  it('publishes from a pushed tag or a branch, and never makes a tag unasked', () => {
    const { github } = open();
    const create = (release: object) =>
      github.writeRelease(owner, name, {
        action: 'create',
        release: { ...text, ...release } as ReleaseText,
      });
    expect(() => create({ tag: 'v0.9.0' })).toThrow(/Push it first/);
    expect(github.hasTag(owner, name, 'v0.9.0')).toBe(false);
    create({ tag: 'v0.9.0', target: 'main' });
    expect(github.hasTag(owner, name, 'v0.9.0')).toBe(true);
    expect(() => create({ tag: 'v0.8.0' })).toThrow(/already_exists/);
  });
  it('writes notes from the commits since the last release when no pull request was merged', () => {
    const { github, store, repo } = open();
    const main = repo.refs.get('main')!;
    const tip = store.create(store.get(main).tree, 'Add runway lights\n\nDetails', [main], {
      name: 'Cat',
      email: 'cat@example.com',
    });
    repo.refs.set('main', tip);
    const notes = github.writeRelease(owner, name, {
      action: 'notes',
      tag: 'v0.9.0',
      target: 'main',
    }) as { body: string };
    expect(notes.body).toMatch(/^## What's Changed\n/);
    expect(notes.body).toContain(`* Add runway lights (${tip.slice(0, 7)})`);
    expect(notes.body).not.toContain('Details');
    expect(notes.body).toMatch(
      /\*\*Full Changelog\*\*: https:\/\/github\.com\/\S+\/compare\/v0\.8\.0\.\.\.v0\.9\.0$/,
    );
  });
  it('makes a draft’s tag only when it is published, and deletes only drafts', () => {
    const { github } = open();
    const release = { ...text, tag: 'v1.0.0', target: 'main' };
    const write = (request: ReleaseAction) => github.writeRelease(owner, name, request);
    const { id } = write({ action: 'create', release: { ...release, draft: true } }) as Release;
    expect(github.hasTag(owner, name, 'v1.0.0')).toBe(false);
    write({ action: 'edit', id, release });
    expect(github.hasTag(owner, name, 'v1.0.0')).toBe(true);
    expect(() => write({ action: 'delete_draft', id })).toThrow(/published/);
  });
});

describe('sandbox security alerts', () => {
  it('lists the sample alerts and reports turned-off kinds elsewhere', () => {
    const { github } = open();
    const found = github.security(owner, name);
    expect(found.dependabot.alerts.map((alert) => alert.severity)).toEqual(['critical', 'medium']);
    expect(found.code_scanning.alerts[0]).toMatchObject({ line: 14, severity: 'high' });
    // Answers are copies: changing one leaves the sample alone.
    found.dependabot.alerts.length = 0;
    expect(github.security(owner, name).dependabot.alerts).toHaveLength(2);
    const tools = github.security('kitten', 'runway-tools');
    expect(tools.dependabot.unavailable).toMatch(/disabled/);
    expect(tools.code_scanning.alerts).toEqual([]);
    expect(() => github.security('kitten', 'missing')).toThrow(/Not Found/);
  });
});
