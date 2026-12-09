import { describe, expect, it } from 'vitest';
import { authorsOf, isFiltering, passesFilter, sinceDate } from './historyFilter';
import type { Commit } from './types';

const commit = (author: string, date: string, email = 'x@example.com') =>
  ({ oid: '1', parents: [], author, email, date, subject: '' }) as Commit;

describe('history filters', () => {
  it('counts periods back from today', () => {
    expect(sinceDate(0)).toBeUndefined();
    expect(sinceDate(7, new Date(2026, 11, 9))).toBe('2026-12-02');
    expect(sinceDate(30, new Date(2026, 0, 15))).toBe('2025-12-16');
  });
  it('matches authors by name or email, and dates by day', () => {
    const tabby = commit('Tabby Reviewer', '2026-12-05T10:00:00Z', 'tabby@example.com');
    expect(passesFilter(tabby, { author: 'tabby' })).toBe(true);
    expect(passesFilter(tabby, { author: 'kit' })).toBe(false);
    expect(passesFilter(tabby, { since: '2026-12-05', until: '2026-12-05' })).toBe(true);
    expect(passesFilter(tabby, { since: '2026-12-06' })).toBe(false);
    expect(isFiltering({})).toBe(false);
    expect(isFiltering({ author: 'a' })).toBe(true);
  });
  it('lists the most frequent authors first', () => {
    const list = [commit('B', ''), commit('A', ''), commit('B', '')];
    expect(authorsOf(list)).toEqual(['B', 'A']);
  });
});
