import { expect, it } from 'vitest';
import { timeAgo } from './time';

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
