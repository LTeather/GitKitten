import { expect, it } from 'vitest';
import { parseCoAuthors, withCoAuthors } from './coauthors';

it('accepts Name <email> entries separated by commas or lines', () => {
  expect(
    parseCoAuthors('Ada Lovelace <ada@example.com>, \n Grace  Hopper <grace@example.com>'),
  ).toEqual({
    authors: ['Ada Lovelace <ada@example.com>', 'Grace Hopper <grace@example.com>'],
    invalid: [],
  });
  expect(parseCoAuthors('ada@example.com, Bob <bob>').invalid).toEqual([
    'ada@example.com',
    'Bob <bob>',
  ]);
  expect(parseCoAuthors('  ').authors).toEqual([]);
});

it('adds trailers after a blank line without repeating credited authors', () => {
  expect(withCoAuthors('Fix gates', ['Ada <ada@example.com>'])).toBe(
    'Fix gates\n\nCo-authored-by: Ada <ada@example.com>',
  );
  const credited = 'Fix gates\n\nCo-authored-by: Ada <ada@example.com>';
  expect(withCoAuthors(credited, ['Ada <ada@example.com>'])).toBe(credited);
  expect(withCoAuthors('Fix gates', [])).toBe('Fix gates');
});
