import type { Commit } from './types';

/** Limits on which commits a history search finds; dates are YYYY-MM-DD, both included. */
export interface HistoryFilter {
  author?: string;
  since?: string;
  until?: string;
}

/** The date choices, as days back from today; 0 is any time. */
export const PERIODS = [
  { days: 0, label: 'Any time' },
  { days: 1, label: 'Since yesterday' },
  { days: 7, label: 'Past week' },
  { days: 30, label: 'Past month' },
  { days: 90, label: 'Past 3 months' },
  { days: 365, label: 'Past year' },
] as const;

const day = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** The first day a period includes, counted back from `now`. */
export function sinceDate(days: number, now = new Date()): string | undefined {
  if (!days) return undefined;
  const start = new Date(now);
  start.setDate(start.getDate() - days);
  return day(start);
}

export const isFiltering = (filter: HistoryFilter) =>
  !!(filter.author || filter.since || filter.until);

/** Whether a loaded commit passes the filter, the way the search would judge it. */
export function passesFilter(commit: Commit, filter: HistoryFilter): boolean {
  if (filter.author) {
    const who = `${commit.author} <${commit.email}>`.toLowerCase();
    if (!who.includes(filter.author.toLowerCase())) return false;
  }
  const date = day(new Date(commit.date));
  if (filter.since && date < filter.since) return false;
  if (filter.until && date > filter.until) return false;
  return true;
}

/** The loaded history's authors, most frequent first. */
export function authorsOf(commits: Commit[]): string[] {
  const counts = new Map<string, number>();
  for (const commit of commits) counts.set(commit.author, (counts.get(commit.author) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
}
