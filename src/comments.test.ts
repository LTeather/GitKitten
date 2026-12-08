import { expect, it } from 'vitest';
import { react, threadsByComment, type ReviewThread } from './comments';

it('adds a reaction, and takes it back', () => {
  const before = { counts: { '+1': 2 }, mine: [] };
  const after = react(before, '+1');
  expect(after).toEqual({ counts: { '+1': 3 }, mine: ['+1'] });
  expect(react(after, '+1')).toEqual(before);
  expect(react(before, 'eyes').counts).toEqual({ '+1': 2, eyes: 1 });
  // Counts read before one's own reaction never go below none.
  expect(react({ counts: {}, mine: ['heart'] }, 'heart').counts).toEqual({ heart: 0 });
});
it('finds a thread by any of its comments', () => {
  const thread = { id: 'T1', comments: [1, 4] } as ReviewThread;
  const map = threadsByComment([thread]);
  expect(map.get(4)).toBe(thread);
  expect(map.get(2)).toBeUndefined();
});
