import { expect, it } from 'vitest';
import {
  coAuthorAt,
  completeCoAuthor,
  historyAuthors,
  matchingPeople,
  otherPeople,
  parseCoAuthors,
  withCoAuthors,
} from './coauthors';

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

const ada = { name: 'Ada Lovelace', email: 'ada@example.com', avatar: 'https://a/u/1?v=4' };
const grace = { name: 'Grace Hopper', email: 'grace@example.com' };

it('lists each person once, without those excluded', () => {
  expect(
    historyAuthors([
      { author: 'Ada', email: 'ada@example.com' },
      { author: 'Ada L', email: 'ADA@example.com' },
    ]),
  ).toEqual([{ name: 'Ada', email: 'ada@example.com' }]);
  // The same picture is the same account; a name with a comma cannot be listed.
  const account = { name: 'ada', email: '1+ada@example.com', avatar: 'https://a/u/1?s=64' };
  const unlistable = { name: 'Hopper, Grace', email: 'g@example.com' };
  expect(otherPeople([ada, account, unlistable, grace], [])).toEqual([ada, grace]);
  expect(otherPeople([ada, grace], [{ email: 'GRACE@example.com' }])).toEqual([ada]);
  expect(otherPeople([ada, grace], [account])).toEqual([grace]);
});

it('finds the co-author being typed', () => {
  expect(coAuthorAt('', 0)).toEqual({ kind: 'author', query: '', start: 0 });
  expect(coAuthorAt('Ada <ada@example.com>, @gr', 26)).toMatchObject({ query: 'gr', start: 22 });
  expect(coAuthorAt(', x', 0)).toMatchObject({ query: '', start: 0 });
  expect(coAuthorAt('Ada <ada@example.com>', 5)).toBeNull();
});

it('matches people by the start of their name first, then anywhere', () => {
  expect(matchingPeople([ada, grace], '')).toEqual([ada, grace]);
  expect(matchingPeople([ada, grace], 'HOPPER')).toEqual([grace]);
  expect(matchingPeople([ada, grace], 'grace@')).toEqual([grace]);
  expect(matchingPeople([{ ...ada, name: 'Al Grace' }, grace], 'gr')[0]).toBe(grace);
});

it('completes a co-author and keeps the others', () => {
  const first = 'Ada Lovelace <ada@example.com>, ';
  expect(completeCoAuthor('ad', coAuthorAt('ad', 2)!, ada)).toEqual({
    text: first,
    caret: first.length,
  });
  expect(completeCoAuthor(`${first}gr`, coAuthorAt(`${first}gr`, 34)!, grace).text).toBe(
    `${first}Grace Hopper <grace@example.com>, `,
  );
  const before = 'ad, Grace Hopper <grace@example.com>';
  expect(completeCoAuthor(before, coAuthorAt(before, 2)!, ada).text).toBe(
    `${first}Grace Hopper <grace@example.com>`,
  );
});
