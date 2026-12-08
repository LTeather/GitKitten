import { expect, it } from 'vitest';
import { moved, parsePins, pinnedFirst, toggled } from './pins';

it('reads stored pins and ignores malformed ones', () => {
  const empty = { repositories: [], branches: {} };
  for (const text of [null, 'nonsense', 'null', '[]', '{"repositories":3,"branches":["x"]}'])
    expect(parsePins(text)).toEqual(empty);
  expect(
    parsePins('{"repositories":["/a",1],"branches":{"/a":["refs/heads/main",null],"/b":[]}}'),
  ).toEqual({ repositories: ['/a'], branches: { '/a': ['refs/heads/main'] } });
});

it('moves a pin into the place of another', () => {
  expect(moved(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a']);
  expect(moved(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
  expect(moved(['a', 'b'], 'a', 'gone')).toEqual(['a', 'b']);
  expect(moved(['a', 'b'], 'gone', 'a')).toEqual(['a', 'b']);
});

it('toggles pins and lists them first, in the order they were pinned', () => {
  expect(toggled(['a'], 'b')).toEqual(['a', 'b']);
  expect(toggled(['a', 'b'], 'a')).toEqual(['b']);
  expect(pinnedFirst(['a', 'b', 'c', 'd'], ['d', 'gone', 'b'], (item) => item)).toEqual([
    'd',
    'b',
    'a',
    'c',
  ]);
});
