import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previousTag, releaseNotes } from './release-notes.mjs';

const link = '**Full Changelog**: https://github.com/cat/kitten/compare/v1.0.6...v1.0.7';
const sha = (start) => start.padEnd(40, '0');

test('the previous release comes from GitHub’s changelog link', () => {
  assert.equal(previousTag(link), 'v1.0.6');
  assert.equal(previousTag('https://h/c/k/compare/app/v1%231...app/v2'), 'app/v1#1');
  assert.equal(previousTag('https://github.com/cat/kitten/commits/v1.0.0'), null);
  assert.equal(previousTag('https://h/c/k/compare/-x...v2'), null);
  assert.equal(previousTag('https://h/c/k/compare/%E0...v2'), null);
});

test('without pull requests the notes list the commits since the previous release', () => {
  const calls = [];
  const git = (args) => {
    calls.push(args);
    return args[0] === 'log'
      ? `${sha('962b96a')}\x1fAllow reactions\n${sha('94cd7bb')}\x1f  \n${sha('215ae4c')}\x1fAnnounce updates\n`
      : 'ok';
  };
  assert.equal(
    releaseNotes(link, 'v1.0.7', git),
    `## What's Changed\n* Allow reactions (962b96a)\n* Announce updates (215ae4c)\n\n${link}`,
  );
  assert.deepEqual(calls.at(-1), [
    'log',
    '--reverse',
    '--no-merges',
    '--format=%H%x1f%s',
    'refs/tags/v1.0.6..refs/tags/v1.0.7',
    '--',
  ]);
});

test('GitHub’s notes stay when they list pull requests or the commits cannot be read', () => {
  const listed = `## What's Changed\n* Fix by @cat in https://x/pull/1\n\n${link}`;
  const never = () => assert.fail('git should not run');
  assert.equal(releaseNotes(listed, 'v1.0.7', never), listed);
  const first = '**Full Changelog**: https://h/c/k/commits/v1';
  assert.equal(releaseNotes(first, 'v1', never), first);
  const missing = () => {
    throw Error('unknown revision');
  };
  assert.equal(releaseNotes(link, 'v1.0.7', missing), link);
  assert.equal(
    releaseNotes(link, 'v1.0.7', () => ''),
    link,
  );
});

test('long ranges stop at the limit and count the rest', () => {
  const log = Array.from({ length: 302 }, (_, i) => `${sha(i.toString(16))}\x1fChange ${i}`).join(
    '\n',
  );
  const notes = releaseNotes(link, 'v1.0.7', (args) => (args[0] === 'log' ? log : ''));
  assert.match(notes, /\* Change 299 \(12b0000\)\n\* …and 2 more commits\n\n/);
  assert.doesNotMatch(notes, /Change 300/);
});
