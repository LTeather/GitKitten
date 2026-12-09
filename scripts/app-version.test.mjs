import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appVersion, isLocalTag, latestVersion, versionFromTag } from './app-version.mjs';
import { tauriArgs } from './tauri.mjs';

test('only stable release tags name a version', () => {
  assert.equal(versionFromTag('v1.20.3'), '1.20.3');
  for (const tag of ['1.2.3', 'v.0.2.0', 'v1.2', 'v1.2.3-beta.1', 'v01.2.3', ''])
    assert.equal(versionFromTag(tag), null, tag);
});

test('a local release tag names the same version as its stable tag', () => {
  assert.equal(versionFromTag('v1.1.0L'), '1.1.0');
  assert.equal(isLocalTag('v1.1.0L'), true);
  assert.equal(isLocalTag('v1.1.0'), false);
  for (const tag of ['v1.1.0l', 'v1.1.0LL', 'v1.1L', 'v1.1.0-beta.1L', 'vL']) {
    assert.equal(versionFromTag(tag), null, tag);
    assert.equal(isLocalTag(tag), false, tag);
  }
  assert.equal(latestVersion(['v1.0.7', 'v1.1.0L']), '1.1.0');
});

test('the highest stable tag wins, compared numerically', () => {
  assert.equal(latestVersion(['v0.2.0', 'v0.10.0', 'v0.9.1', 'v1.0.0-rc.1', 'v.3.0.0']), '0.10.0');
  assert.equal(latestVersion(['v2.0.0-beta.1', 'nightly']), null);
});

test('falls back to package.json without usable tags', () => {
  const root = mkdtempSync(join(tmpdir(), 'gitkitten-version-'));
  try {
    writeFileSync(join(root, 'package.json'), JSON.stringify({ version: '0.4.0' }));
    assert.equal(
      appVersion(root, () => ['v0.3.0', 'v0.3.1']),
      '0.3.1',
    );
    assert.equal(
      appVersion(root, () => []),
      '0.4.0',
    );
    assert.equal(
      appVersion(root, () => {
        throw new Error('not a git repository');
      }),
      '0.4.0',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('builds and dev runs get the version before any other option', () => {
  assert.deepEqual(tauriArgs(['build', '--bundles', 'nsis', '--', '--locked'], '1.2.3'), [
    'build',
    '--config',
    '{"version":"1.2.3"}',
    '--bundles',
    'nsis',
    '--',
    '--locked',
  ]);
  assert.deepEqual(tauriArgs(['info'], '1.2.3'), ['info']);
});
