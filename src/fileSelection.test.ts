import { expect, it } from 'vitest';
import { fileRange } from './fileSelection';
it('selects forward and reverse ranges in the visible order', () => {
  expect(fileRange(['a', 'b', 'c', 'd'], 'b', 'd')).toEqual(['b', 'c', 'd']);
  expect(fileRange(['a', 'b', 'c', 'd'], 'd', 'b')).toEqual(['b', 'c', 'd']);
});
it('starts a fresh range when its anchor is hidden or removed', () => {
  expect(fileRange(['a', 'c'], 'b', 'c')).toEqual(['c']);
  expect(fileRange(['a', 'c'], null, 'c')).toEqual(['c']);
  expect(fileRange(['a', 'c'], 'a', 'b')).toEqual([]);
});
