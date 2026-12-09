import { describe, expect, it } from 'vitest';
import { finishedRuns, newAlerts, type Alert, type StartedRun } from './alerts';

const alert = (number: number): Alert => ({
  repo: 'kitten/cat',
  number,
  title: `Change ${number}`,
});

it('remembers quietly at first, then reports only what is new', () => {
  const first = newAlerts(null, { reviews: [alert(1)], failing: [alert(2)] });
  expect(first.notices).toEqual([]);
  const second = newAlerts(first.seen, { reviews: [alert(1), alert(3)], failing: [] });
  expect(second.notices).toEqual([
    {
      title: 'Review requested',
      body: 'Change 3 (kitten/cat#3)',
      target: { repo: 'kitten/cat', pull: 3 },
    },
  ]);
  // Checks that pass and then fail again are news again.
  const third = newAlerts(second.seen, { reviews: [alert(1), alert(3)], failing: [alert(2)] });
  expect(third.notices).toEqual([
    {
      title: 'Checks failed',
      body: 'Change 2 (kitten/cat#2)',
      target: { repo: 'kitten/cat', pull: 2 },
    },
  ]);
});
it('summarises many at once and keeps memory of a full list', () => {
  const none = { reviews: [], failing: [] };
  expect(newAlerts(none, { reviews: [1, 2, 3, 4].map(alert), failing: [] }).notices).toEqual([
    { title: '4 new review requests', body: 'kitten/cat#1, kitten/cat#2 and 2 more' },
  ]);
  const full = Array.from({ length: 50 }, (_, index) => alert(index + 10));
  const { seen } = newAlerts(
    { reviews: ['kitten/cat#1'], failing: [] },
    { reviews: full, failing: [] },
  );
  expect(seen.reviews).toContain('kitten/cat#1');
});
describe('finished workflow runs', () => {
  const run = (id: number, conclusion: string | null, extra: Partial<StartedRun> = {}) => ({
    id,
    attempt: 1,
    name: 'CI',
    title: 'Open gates',
    branch: 'main',
    event: 'push',
    status: conclusion ? 'completed' : 'in_progress',
    conclusion,
    pulls: [],
    ...extra,
  });
  const look = (
    seen: ReadonlySet<string> | undefined,
    runs: StartedRun[],
    reported?: (run: StartedRun) => boolean,
  ) => finishedRuns('kitten/cat', seen, runs, reported);

  it('reports each result once, and again after a re-run', () => {
    const first = look(undefined, [run(1, 'failure'), run(2, null)]);
    expect(first.notices).toEqual([]);
    const second = look(first.seen, [run(1, 'failure'), run(2, 'success')]);
    expect(second.notices).toEqual([
      {
        title: 'CI succeeded',
        body: 'Open gates (kitten/cat, main)',
        target: { repo: 'kitten/cat', run: 2 },
      },
    ]);
    const third = look(second.seen, [run(1, 'failure', { attempt: 2 }), run(2, 'success')]);
    expect(third.notices.map((notice) => notice.title)).toEqual(['CI failed']);
    expect(third.failed).toHaveLength(1);
  });
  it('leaves out what is not news', () => {
    const none = new Set<string>();
    expect(
      look(none, [run(1, 'cancelled'), run(2, 'skipped'), run(3, 'success', { event: 'schedule' })])
        .notices,
    ).toEqual([]);
    expect(look(none, [run(1, 'failure', { event: 'schedule' })]).notices).toHaveLength(1);
    expect(look(none, [run(1, 'failure', { pulls: [7] })], () => true).notices).toEqual([]);
  });
  it('remembers unwanted results without reporting them', () => {
    const runs = [run(1, 'failure', { name: 'Nightly' }), run(2, 'failure')];
    const result = finishedRuns(
      'kitten/cat',
      new Set(),
      runs,
      undefined,
      ({ name }) => name !== 'Nightly',
    );
    expect(result.notices.map((notice) => notice.title)).toEqual(['CI failed']);
    // Its pull request's failed checks are still news.
    expect(result.failed.map(({ id }) => id)).toEqual([2]);
    // Unmuting does not announce old runs.
    expect(look(result.seen, runs).notices).toEqual([]);
  });
  it('summarises many at once', () => {
    const runs = [run(1, 'success'), run(2, 'success'), run(3, 'success'), run(4, 'timed_out')];
    expect(look(new Set(), runs).notices).toEqual([
      { title: '4 actions finished', body: 'kitten/cat: 3 succeeded, 1 failed' },
    ]);
  });
});
