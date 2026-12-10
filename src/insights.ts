// Commit activity and contributors, summarised from the history already loaded.
import type { Commit } from './types';

/** Weeks of activity shown at most: the year up to the newest commit. */
export const INSIGHT_WEEKS = 52;
/** Contributors listed at most; the rest are summed as others. */
export const INSIGHT_PEOPLE = 12;

export interface Contributor {
  /** The name on their newest commit. */
  name: string;
  email: string;
  commits: number;
  first: string;
  last: string;
  /** Commits in each of the summary's weeks. */
  weeks: number[];
}
export interface Insights {
  /** Commits counted: loaded ones other than merges. */
  commits: number;
  merges: number;
  first: string | null;
  last: string | null;
  /** Monday of each week shown (`YYYY-MM-DD`, local time), oldest first. */
  weekStarts: string[];
  weeks: number[];
  /** Commits by local weekday (Monday first) and hour. */
  hours: number[][];
  contributors: Contributor[];
  /** People beyond the listed contributors, and their commits. */
  others: { people: number; commits: number };
}

const DAY = 86_400_000;
const pad = (value: number) => String(value).padStart(2, '0');
const isoDay = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
/** Midnight on the Monday of a date's week, in local time. */
function weekStart(date: Date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

/**
 * Who committed when, over the commits given. Merge commits are left out, as
 * GitHub's own graphs do, and people are matched by email whatever their name.
 */
export function summarise(commits: Commit[]): Insights {
  const counted: { commit: Commit; date: Date }[] = [];
  let merges = 0;
  for (const commit of commits) {
    if (commit.parents.length > 1) {
      merges++;
      continue;
    }
    const date = new Date(commit.date);
    if (!Number.isNaN(date.getTime())) counted.push({ commit, date });
  }
  const hours = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  if (!counted.length)
    return {
      commits: 0,
      merges,
      first: null,
      last: null,
      weekStarts: [],
      weeks: [],
      hours,
      contributors: [],
      others: { people: 0, commits: 0 },
    };

  let newest = counted[0];
  let oldest = counted[0];
  for (const entry of counted) {
    if (entry.date > newest.date) newest = entry;
    if (entry.date < oldest.date) oldest = entry;
  }
  // Calendar weeks from the oldest commit, or a year back, to the newest.
  const lastWeek = weekStart(newest.date);
  const firstWeek = new Date(lastWeek);
  firstWeek.setDate(firstWeek.getDate() - (INSIGHT_WEEKS - 1) * 7);
  const from = weekStart(oldest.date) > firstWeek ? weekStart(oldest.date) : firstWeek;
  const weekStarts: string[] = [];
  for (const day = new Date(from); day <= lastWeek; day.setDate(day.getDate() + 7))
    weekStarts.push(isoDay(day));
  const weekNumbers = new Map(weekStarts.map((day, index) => [day, index]));
  const weekIndex = (date: Date) => weekNumbers.get(isoDay(weekStart(date))) ?? -1;
  const weeks = Array<number>(weekStarts.length).fill(0);

  const people = new Map<string, Contributor & { newest: Date }>();
  for (const { commit, date } of counted) {
    hours[(date.getDay() + 6) % 7][date.getHours()]++;
    const week = date >= from ? weekIndex(date) : -1;
    if (week >= 0) weeks[week]++;
    const key = (commit.email || commit.author).trim().toLowerCase();
    let person = people.get(key);
    if (!person) {
      person = {
        name: commit.author,
        email: commit.email,
        commits: 0,
        first: commit.date,
        last: commit.date,
        weeks: Array<number>(weekStarts.length).fill(0),
        newest: date,
      };
      people.set(key, person);
    }
    person.commits++;
    if (week >= 0) person.weeks[week]++;
    if (date >= person.newest) {
      person.newest = date;
      person.name = commit.author;
      person.last = commit.date;
    }
    if (date < new Date(person.first)) person.first = commit.date;
  }
  const ranked = [...people.values()]
    .sort((a, b) => b.commits - a.commits || b.newest.getTime() - a.newest.getTime())
    .map(({ newest: _, ...person }) => person);
  const rest = ranked.slice(INSIGHT_PEOPLE);
  return {
    commits: counted.length,
    merges,
    first: oldest.commit.date,
    last: newest.commit.date,
    weekStarts,
    weeks,
    hours,
    contributors: ranked.slice(0, INSIGHT_PEOPLE),
    others: { people: rest.length, commits: rest.reduce((sum, person) => sum + person.commits, 0) },
  };
}

/** How many whole days the commits span, at least one. */
export const spanDays = (insights: Insights) =>
  insights.first && insights.last
    ? Math.max(1, Math.round((Date.parse(insights.last) - Date.parse(insights.first)) / DAY) + 1)
    : 0;

/** The busiest weekday and hour, for a sentence under the chart. */
export function busiest(insights: Insights) {
  let best = { day: -1, hour: -1, commits: 0 };
  insights.hours.forEach((row, day) =>
    row.forEach((commits, hour) => {
      if (commits > best.commits) best = { day, hour, commits };
    }),
  );
  return best.commits ? best : null;
}
