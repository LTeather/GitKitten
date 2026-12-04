import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareRelease } from './release-version.mjs';

test('tag sets every package version and preserves dependency versions', () => {
  const root = mkdtempSync(join(tmpdir(), 'gitkitten-release-'));
  try {
    mkdirSync(join(root, 'src-tauri'));
    writeFileSync(join(root, 'package.json'), JSON.stringify({ version: '0.1.0' }));
    writeFileSync(
      join(root, 'package-lock.json'),
      JSON.stringify({
        version: '0.1.0',
        packages: { '': { version: '0.1.0' }, dependency: { version: '9.0.0' } },
      }),
    );
    writeFileSync(join(root, 'src-tauri/tauri.conf.json'), JSON.stringify({ version: '0.1.0' }));
    writeFileSync(
      join(root, 'src-tauri/Cargo.toml'),
      '[package]\nname = "gitkitten"\nversion = "0.1.0"\n\n[dependencies]\nserde = "1"\n',
    );
    writeFileSync(
      join(root, 'src-tauri/Cargo.lock'),
      '[[package]]\nname = "dependency"\nversion = "9.0.0"\n\n[[package]]\nname = "gitkitten"\nversion = "0.1.0"\n',
    );
    assert.equal(prepareRelease(root, 'v1.20.3'), '1.20.3');
    for (const name of ['package.json', 'package-lock.json', 'src-tauri/tauri.conf.json']) {
      assert.equal(JSON.parse(readFileSync(join(root, name))).version, '1.20.3');
    }
    const lock = JSON.parse(readFileSync(join(root, 'package-lock.json')));
    assert.equal(lock.packages[''].version, '1.20.3');
    assert.equal(lock.packages.dependency.version, '9.0.0');
    assert.match(readFileSync(join(root, 'src-tauri/Cargo.toml'), 'utf8'), /version = "1.20.3"/);
    assert.match(
      readFileSync(join(root, 'src-tauri/Cargo.lock'), 'utf8'),
      /name = "gitkitten"\nversion = "1.20.3"/,
    );
    assert.match(
      readFileSync(join(root, 'src-tauri/Cargo.lock'), 'utf8'),
      /name = "dependency"\nversion = "9.0.0"/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('invalid and prerelease tags are rejected before reading or writing files', () => {
  for (const tag of ['', '1.2.3', 'v01.2.3', 'v1.2', 'v1.2.3-beta.1', 'v1.2.3+build']) {
    assert.throws(() => prepareRelease('nonexistent-release-fixture', tag), /stable version tag/);
  }
});
