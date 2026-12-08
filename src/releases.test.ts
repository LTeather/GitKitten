import { expect, it } from 'vitest';
import { releaseTitle, sortTags, tagState, validTag } from './releases';

it('checks tag names before they are sent', () => {
  for (const tag of ['v1.0.0', 'app/v2', '1.0-beta.1', 'größe']) expect(validTag(tag)).toBe(true);
  for (const tag of [
    '',
    'a b',
    '-v1',
    '/v1',
    'v1/',
    'a..b',
    'v1.',
    'v1.lock',
    'a@{1}',
    'a~1',
    'a^',
    'a\\b',
  ])
    expect(validTag(tag), tag).toBe(false);
});
it('never lets GitHub make a tag that exists here', () => {
  expect(tagState('', null, [])).toBe('empty');
  expect(tagState('a b', null, [])).toBe('invalid');
  expect(tagState('v1', null, ['v1'])).toBe('unknown');
  expect(tagState('v1', true, ['v1'])).toBe('github');
  expect(tagState('v1', false, ['v1'])).toBe('local');
  expect(tagState('v1', false, ['v2'])).toBe('new');
});
it('sorts versions by number and names untitled releases by tag', () => {
  expect(sortTags(['v1.9', 'v1.10', 'v0.2'])).toEqual(['v1.10', 'v1.9', 'v0.2']);
  expect(releaseTitle({ name: ' ', tag_name: 'v1' })).toBe('v1');
  expect(releaseTitle({ name: 'First', tag_name: 'v1' })).toBe('First');
});
