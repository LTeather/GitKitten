import { expect, it } from 'vitest';
import { parsePins, pinnedFirst, toggled } from './pins';

it('reads stored pins and ignores malformed ones', () => {
  const empty = { repositories: [], branches: {} };
  for (const text of [null, 'nonsense', 'null', '[]', '{"repositories":3,"branches":["x"]}'])
    expect(parsePins(text)).toEqual(empty);
  expect(
    parsePins('{"repositories":["/a",1],"branches":{"/a":["refs/heads/main",null],"/b":[]}}'),
  ).toEqual({ repositories: ['/a'], branches: { '/a': ['refs/heads/main'] } });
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
