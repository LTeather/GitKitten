import { describe, expect, it } from 'vitest';
import { busiest, INSIGHT_PEOPLE, INSIGHT_WEEKS, spanDays, summarise } from './insights';
import type { Commit } from './types';

let next = 0;
const commit = (author: string, date: Date, parents = 1, email = `${author}@example.com`) =>
  ({
    oid: String(++next).padStart(40, '0'),
    parents: Array.from({ length: parents }, (_, i) => `p${i}`),
    author,
    email,
    date: date.toISOString(),
    subject: 'Change',
  }) satisfies Commit;
// Local times, so weekdays and hours do not depend on the test machine's zone.
const at = (day: number, hour = 12) => new Date(2026, 10, day, hour);

describe('insights', () => {
  it('counts commits by person, week and hour, leaving out merges', () => {
    const found = summarise([
      commit('Ana', at(30, 9)), // Monday
      commit('Ana', at(30, 9)),
      commit('Sam', at(24, 22)), // Tuesday a week earlier
      commit('Merge', at(30), 2),
    ]);
    expect(found.commits).toBe(3);
    expect(found.merges).toBe(1);
    expect(found.weekStarts).toEqual(['2026-11-23', '2026-11-30']);
    expect(found.weeks).toEqual([1, 2]);
    expect(found.hours[0][9]).toBe(2);
    expect(found.hours[1][22]).toBe(1);
    expect(found.contributors.map((person) => [person.name, person.commits, person.weeks])).toEqual(
      [
        ['Ana', 2, [0, 2]],
        ['Sam', 1, [1, 0]],
      ],
    );
    expect(busiest(found)).toEqual({ day: 0, hour: 9, commits: 2 });
    expect(spanDays(found)).toBe(6);
  });

  it('matches people by email and names them as their newest commit does', () => {
    const found = summarise([
      commit('ana', at(2), 1, 'ANA@example.com'),
      commit('Ana Lopez', at(9), 1, 'ana@example.com'),
    ]);
    expect(found.contributors).toHaveLength(1);
    expect(found.contributors[0]).toMatchObject({ name: 'Ana Lopez', commits: 2 });
    expect(found.contributors[0].first).toBe(at(2).toISOString());
  });

  it('shows at most a year of weeks and sums people beyond the list', () => {
    const commits = [commit('Old', new Date(2020, 0, 6)), commit('New', at(30))];
    for (let i = 0; i < INSIGHT_PEOPLE + 2; i++) commits.push(commit(`P${i}`, at(16)));
    const found = summarise(commits);
    expect(found.weeks).toHaveLength(INSIGHT_WEEKS);
    // Counted as a contributor, though older than the weeks shown.
    expect(found.commits).toBe(INSIGHT_PEOPLE + 4);
    expect(found.weeks.reduce((a, b) => a + b)).toBe(INSIGHT_PEOPLE + 3);
    expect(found.contributors).toHaveLength(INSIGHT_PEOPLE);
    expect(found.others).toEqual({ people: 4, commits: 4 });
  });

  it('is empty without commits', () => {
    const found = summarise([commit('Merge', at(1), 2)]);
    expect(found).toMatchObject({ commits: 0, merges: 1, weeks: [], contributors: [] });
    expect(busiest(found)).toBeNull();
    expect(spanDays(found)).toBe(0);
  });
});
