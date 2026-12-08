import { expect, it } from 'vitest';
import { isMuted, parseMutes, toggledMute } from './mutes';

const ci = { repo: 'kitten/cat', workflow: 'CI' };

it('mutes one workflow of one repository, and unmutes it', () => {
  const list = toggledMute([], ci);
  expect(isMuted(list, { ...ci, repo: 'Kitten/Cat' })).toBe(true);
  expect(isMuted(list, { ...ci, workflow: 'Release' })).toBe(false);
  expect(isMuted(list, { ...ci, repo: 'kitten/dog' })).toBe(false);
  expect(toggledMute(list, { ...ci, repo: 'Kitten/Cat' })).toEqual([]);
});
it('ignores malformed storage', () => {
  expect(parseMutes(null)).toEqual([]);
  expect(parseMutes('{')).toEqual([]);
  expect(parseMutes('{"repo":"a/b"}')).toEqual([]);
  expect(parseMutes(JSON.stringify([null, 'CI', { repo: 'a/b' }, ci]))).toEqual([ci]);
});
