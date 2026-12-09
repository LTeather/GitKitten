import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import {
  TARGETS,
  hostTarget,
  ignoresLocalTags,
  localReleaseTag,
  nextVersion,
  releaseFiles,
  remoteTagCommit,
  updaterRepository,
} from './release-local.mjs';
import { releaseManifest } from './release-manifest.mjs';

const fresh = () => ({ mtimeMs: 2000 });

test('the release workflow ignores local release tags', () => {
  const workflow = parse(readFileSync('.github/workflows/release.yml', 'utf8'));
  assert.deepEqual(workflow.on.push.tags, ['v*', '!v*L']);
});

test('a new tag raises the latest version or names a higher one', () => {
  assert.equal(nextVersion('patch', '1.0.7'), '1.0.8');
  assert.equal(nextVersion('minor', '1.0.7'), '1.1.0');
  assert.equal(nextVersion('major', '1.0.7'), '2.0.0');
  for (const request of ['1.1.0', 'v1.1.0', 'v1.1.0L']) {
    assert.equal(nextVersion(request, '1.0.7'), '1.1.0', request);
  }
  assert.equal(nextVersion('1.0.0', null), '1.0.0');
  assert.throws(() => nextVersion('1.0.7', '1.0.7'), /not higher than the latest release, 1\.0\.7/);
  assert.throws(() => nextVersion('1.0.6', '1.0.7'), /not higher/);
  assert.throws(() => nextVersion(undefined, '1.0.7'), /the latest is 1\.0\.7/);
  assert.throws(() => nextVersion('1.1', '1.0.7'), /such as 1\.2\.3/);
  assert.throws(() => nextVersion('1.1.0-beta.1', '1.0.7'), /such as 1\.2\.3/);
  assert.throws(() => nextVersion('patch', null), /no earlier release/);
});

test('a tag is only made where the workflow skips it', () => {
  assert.equal(ignoresLocalTags(readFileSync('.github/workflows/release.yml', 'utf8')), true);
  assert.equal(ignoresLocalTags("on:\n  push:\n    tags: ['v*']\n"), false);
  assert.equal(ignoresLocalTags('on: workflow_dispatch\n'), false);
});

test('only a tag ending in L is released locally', () => {
  assert.equal(localReleaseTag(['v1.1.0L']), 'v1.1.0L');
  assert.equal(localReleaseTag(['v1.1.0', 'v1.1.0L']), 'v1.1.0L');
  assert.throws(() => localReleaseTag(['v1.1.0']), /Tag v1\.1\.0L to release locally/);
  assert.throws(() => localReleaseTag(['', 'nightly']), /such as v1\.2\.3L/);
  assert.throws(() => localReleaseTag(['v1.1.0L', 'v1.2.0L']), /several local release tags/);
});

test('publishing without Linux needs only the Windows and Mac updates', () => {
  const assets = [TARGETS.windows, TARGETS.mac].flatMap((target) =>
    releaseFiles(target, '1.1.0', 'bundle', 1000, fresh).map(({ name }) => ({ name })),
  );
  const release = { tagName: 'v1.1.0L', isDraft: true, body: '', assets };
  const build = (skipped) =>
    releaseManifest('v1.1.0L', 'example/GitKitten', release, () => 'signed', skipped);
  assert.throws(() => build(), /Missing signed update for linux-x86_64/);
  assert.deepEqual(Object.keys(build(['linux-x86_64']).platforms).sort(), [
    'darwin-aarch64',
    'windows-x86_64',
  ]);
  assert.throws(() => build(['linux']), /Unknown platform linux/);
  assert.throws(
    () => build(['linux-x86_64', 'darwin-aarch64', 'windows-x86_64']),
    /at least one platform/,
  );
});

test('a local tag publishes its version, linking assets under the tag', () => {
  const assets = Object.values(TARGETS).flatMap((target) =>
    releaseFiles(target, '1.1.0', 'bundle', 1000, fresh).map(({ name }) => ({ name })),
  );
  const release = { tagName: 'v1.1.0L', isDraft: true, body: '', assets };
  const manifest = releaseManifest('v1.1.0L', 'example/GitKitten', release, () => 'signed');
  assert.equal(manifest.version, '1.1.0');
  assert.equal(
    manifest.platforms['windows-x86_64'].url,
    'https://github.com/example/GitKitten/releases/download/v1.1.0L/GitKitten_1.1.0_x64-setup.exe',
  );
});

test('each machine builds only its own release target', () => {
  assert.equal(hostTarget('windows', 'win32', 'x64').target, 'x86_64-pc-windows-msvc');
  assert.equal(hostTarget('mac', 'darwin', 'arm64').target, 'aarch64-apple-darwin');
  assert.equal(hostTarget('linux', 'linux', 'x64').target, 'x86_64-unknown-linux-gnu');
  assert.throws(
    () => hostTarget('mac', 'win32', 'x64'),
    /mac release is built on macOS; this machine runs Windows/,
  );
  assert.throws(() => hostTarget('mac', 'darwin', 'x64'), /built on arm64/);
  assert.throws(() => hostTarget('toString', 'win32', 'x64'), /Choose a release target/);
});

test('uploaded names are exactly what the update manifest requires', () => {
  const assets = Object.values(TARGETS).flatMap((target) =>
    releaseFiles(target, '1.2.3', 'bundle', 1000, fresh).map(({ name }) => ({ name })),
  );
  const release = { tagName: 'v1.2.3', isDraft: true, body: '', assets };
  const manifest = releaseManifest('v1.2.3', 'example/GitKitten', release, () => 'signed');
  assert.deepEqual(Object.keys(manifest.platforms).sort(), [
    'darwin-aarch64',
    'linux-x86_64',
    'windows-x86_64',
  ]);
});

test('the Mac update archive is renamed and keeps its signature', () => {
  const files = releaseFiles(TARGETS.mac, '1.2.3', 'bundle', 1000, fresh);
  assert.deepEqual(files, [
    { path: join('bundle', 'macos', 'GitKitten.app.tar.gz'), name: 'GitKitten_aarch64.app.tar.gz' },
    {
      path: join('bundle', 'macos', 'GitKitten.app.tar.gz.sig'),
      name: 'GitKitten_aarch64.app.tar.gz.sig',
    },
    {
      path: join('bundle', 'dmg', 'GitKitten_1.2.3_aarch64.dmg'),
      name: 'GitKitten_1.2.3_aarch64.dmg',
    },
  ]);
});

test('missing or stale packages are refused', () => {
  const missing = () => {
    throw Error('ENOENT');
  };
  assert.throws(
    () => releaseFiles(TARGETS.windows, '1.2.3', 'bundle', 1000, missing),
    /did not produce nsis\/GitKitten_1\.2\.3_x64-setup\.exe/,
  );
  const stale = () => ({ mtimeMs: 500 });
  assert.throws(
    () => releaseFiles(TARGETS.mac, '1.2.3', 'bundle', 1000, stale),
    /left over from an earlier build/,
  );
});

test('the repository comes from the updater endpoint', () => {
  const config = (endpoint) => ({ plugins: { updater: { endpoints: [endpoint] } } });
  assert.equal(
    updaterRepository(
      config('https://github.com/LTeather/GitKitten/releases/latest/download/latest.json'),
    ),
    'LTeather/GitKitten',
  );
  assert.throws(() => updaterRepository(config('https://example.com/latest.json')), /not a GitHub/);
  assert.throws(() => updaterRepository({}), /not a GitHub/);
});

test('remote tags resolve to their commit, peeling annotated tags', () => {
  assert.equal(remoteTagCommit('aaa\trefs/tags/v1.2.3\n', 'v1.2.3'), 'aaa');
  assert.equal(
    remoteTagCommit('tagobj\trefs/tags/v1.2.3\ncommit\trefs/tags/v1.2.3^{}\n', 'v1.2.3'),
    'commit',
  );
  assert.equal(remoteTagCommit('aaa\trefs/tags/v1.2.30\n', 'v1.2.3'), null);
  assert.equal(remoteTagCommit('', 'v1.2.3'), null);
});
