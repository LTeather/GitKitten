import { expect, it } from 'vitest';
import { complete, matching, matchingNames, tokenAt } from './suggest';

it('finds the reference being typed at the caret', () => {
  expect(tokenAt('Fix #1', 6)).toEqual({ kind: '#', query: '1', start: 4 });
  expect(tokenAt('@', 1)).toEqual({ kind: '@', query: '', start: 0 });
  expect(tokenAt('(@ada-k', 7)).toMatchObject({ kind: '@', query: 'ada-k' });
  expect(tokenAt('Fix #1 now', 10)).toBeNull();
  // Email addresses, headings and colours in code are not references.
  for (const text of ['ada@example', '## ', '## Why', 'color:#fff'])
    expect(tokenAt(text, text.length), text).toBeNull();
});

it('matches the start of a number or name before words in a title', () => {
  const items = [
    { value: '7', label: 'Gate 12 is stuck' },
    { value: '12', label: 'Departure board' },
    { value: '112', label: 'Runway' },
  ];
  expect(matching(items, '12').map((item) => item.value)).toEqual(['12', '7']);
  expect(matching(items, 'BOARD').map((item) => item.value)).toEqual(['12']);
  expect(matching(items, '112')).toEqual([]);
});

it('completes in the middle of a message', () => {
  const item = { value: '12', label: '' };
  expect(complete('See #1 please', { kind: '#', query: '1', start: 4 }, 6, item)).toEqual({
    text: 'See #12 please',
    caret: 8,
  });
  expect(complete('See #', { kind: '#', query: '', start: 4 }, 5, item)).toEqual({
    text: 'See #12 ',
    caret: 8,
  });
});

it('finds people by name, those starting with it first', () => {
  const names = ['tabby-cat', 'catnip', 'Calico'];
  expect(matchingNames(names, '')).toEqual(names);
  expect(matchingNames(names, '@CAT')).toEqual(['catnip', 'tabby-cat']);
  expect(matchingNames(names, 'dog')).toEqual([]);
});
