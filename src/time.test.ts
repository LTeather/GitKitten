import { expect, it } from 'vitest';
import { shortDate, timeAgo } from './time';

it('describes how long ago something happened', () => {
  const now = Date.UTC(2026, 11, 5, 12);
  const ago = (ms: number) => timeAgo(now - ms, now);
  expect(ago(10_000)).toBe('just now');
  expect(ago(60_000)).toBe('1 minute ago');
  expect(ago(12 * 3_600_000)).toBe('12 hours ago');
  expect(ago(3 * 86_400_000)).toBe('3 days ago');
  expect(ago(65 * 86_400_000)).toBe('2 months ago');
  expect(ago(400 * 86_400_000)).toBe('1 year ago');
  // A clock slightly ahead never shows a future time.
  expect(ago(-5_000)).toBe('just now');
});

it('shows recent times as an age and older ones as a date', () => {
  const now = new Date('2026-12-06T12:00:00Z').getTime();
  const format = { month: 'short', day: 'numeric' } as const;
  const at = (minutes: number) => shortDate(now - minutes * 60_000, format, now);
  const date = (minutes: number) =>
    new Date(now - minutes * 60_000).toLocaleDateString(undefined, format);
  expect([0, -2, 59, 60, 1439].map(at)).toEqual([
    'just now',
    'just now',
    '59 min ago',
    '1 hour ago',
    '23 hours ago',
  ]);
  expect(at(1440)).toBe(date(1440));
  expect(at(-60)).toBe(date(-60));
});
