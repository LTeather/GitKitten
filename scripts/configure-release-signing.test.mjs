import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { releaseSigning } from './configure-release-signing.mjs';

const windows = {
  AZURE_CLIENT_ID: 'test-client',
  AZURE_TENANT_ID: 'test-tenant',
  AZURE_SUBSCRIPTION_ID: 'test-subscription',
  AZURE_SIGNING_ENDPOINT: 'https://weu.codesigning.azure.net',
  AZURE_SIGNING_ACCOUNT: 'test-account',
  AZURE_SIGNING_CERTIFICATE_PROFILE: 'test-profile',
};
const mac = {
  APPLE_CERTIFICATE: 'test-certificate',
  APPLE_CERTIFICATE_PASSWORD: 'test-export-password',
  APPLE_SIGNING_IDENTITY: 'Developer ID Application: Test Publisher (TESTTEAM)',
  APPLE_ID: 'publisher@example.com',
  APPLE_PASSWORD: 'test-app-specific-password',
  APPLE_TEAM_ID: 'TESTTEAM',
};

test('Windows fails closed for every missing publisher setting without exposing values', () => {
  for (const name of Object.keys(windows)) {
    const env = { ...windows, [name]: ' ' };
    assert.throws(
      () => releaseSigning('win32', env, '.'),
      (error) => {
        assert.match(error.message, new RegExp(name));
        assert.ok(!error.message.includes('test-client'));
        return true;
      },
    );
  }
});

test('Windows passes the filename as one argument and keeps credentials out of config', () => {
  const config = releaseSigning('win32', windows, 'path with spaces');
  assert.equal(config.enabled, true);
  assert.deepEqual(config.config.bundle.windows.signCommand, {
    cmd: 'pwsh',
    args: [
      '-NoProfile',
      '-NonInteractive',
      '-File',
      resolve('path with spaces', 'scripts/sign-windows.ps1'),
      '%1',
    ],
  });
  assert.ok(!JSON.stringify(config).includes('test-client'));
});

test('Windows rejects non-service endpoints', () => {
  for (const endpoint of [
    'http://weu.codesigning.azure.net',
    'https://codesigning.azure.net.example.com',
    'https://weu.codesigning.azure.net/path',
    'https://user@weu.codesigning.azure.net',
    'https://weu.codesigning.azure.net?query=1',
  ]) {
    assert.throws(() =>
      releaseSigning('win32', { ...windows, AZURE_SIGNING_ENDPOINT: endpoint }, '.'),
    );
  }
});

test('macOS requires signing and notarization credentials and refuses ad-hoc signing', () => {
  for (const name of Object.keys(mac)) {
    assert.throws(() => releaseSigning('darwin', { ...mac, [name]: '' }, '.'));
  }
  assert.throws(() => releaseSigning('darwin', { ...mac, APPLE_SIGNING_IDENTITY: '-' }, '.'));
  assert.deepEqual(releaseSigning('darwin', mac, '.'), { enabled: true, config: {} });
});

test('Linux needs no publisher certificate configuration', () => {
  assert.deepEqual(releaseSigning('linux', {}, '.'), { enabled: false, config: {} });
});

test('releases without publisher setup remain enabled on every platform', () => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    assert.deepEqual(releaseSigning(platform, {}, '.'), { enabled: false, config: {} });
  }
});

test('publisher signing can be required explicitly without changing Linux releases', () => {
  const env = { GITKITTEN_REQUIRE_PUBLISHER_SIGNING: 'true' };
  assert.throws(() => releaseSigning('win32', env, '.'));
  assert.throws(() => releaseSigning('darwin', env, '.'));
  assert.deepEqual(releaseSigning('linux', env, '.'), { enabled: false, config: {} });
});

test('the no-setup CI command succeeds, skips signing and leaves packaging configuration unchanged', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'gitkitten-unsigned-release-'));
  try {
    mkdirSync(resolve(root, 'src-tauri'));
    const configPath = resolve(root, 'src-tauri/tauri.conf.json');
    const original =
      '{"bundle":{"windows":{"nsis":{}}},"plugins":{"updater":{"pubkey":"test-public-key"}}}';
    writeFileSync(configPath, original);
    const outputPath = resolve(root, 'github-output');
    const env = { ...process.env, GITHUB_OUTPUT: outputPath };
    for (const name of [
      ...Object.keys(windows),
      ...Object.keys(mac),
      'GITKITTEN_REQUIRE_PUBLISHER_SIGNING',
    ]) {
      delete env[name];
    }
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL('./configure-release-signing.mjs', import.meta.url))],
      {
        cwd: root,
        env,
      },
    );
    assert.equal(readFileSync(outputPath, 'utf8'), 'enabled=false\n');
    assert.equal(readFileSync(configPath, 'utf8'), original);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
