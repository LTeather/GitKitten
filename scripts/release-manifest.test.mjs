import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { releaseManifest } from './release-manifest.mjs';

function fixture() {
  return {
    tagName: 'v1.2.3',
    isDraft: true,
    body: 'Release notes',
    assets: [
      'GitKitten_1.2.3_x64-setup.exe',
      'GitKitten_aarch64.app.tar.gz',
      'GitKitten_1.2.3_amd64.AppImage',
      'GitKitten_1.2.3_aarch64.dmg',
      'GitKitten_1.2.3_amd64.deb',
    ].flatMap((name) => [{ name }, { name: `${name}.sig` }]),
  };
}

const build = (release = fixture(), signature = (name) => `signed:${name}\n`) =>
  releaseManifest('v1.2.3', 'example/GitKitten', release, signature);

test('complete manifest pairs each architecture with its updater and signature', () => {
  const manifest = build();
  assert.equal(manifest.version, '1.2.3');
  assert.equal(manifest.notes, 'Release notes');
  assert.ok(Number.isFinite(Date.parse(manifest.pub_date)));
  assert.deepEqual(Object.keys(manifest.platforms).sort(), [
    'darwin-aarch64',
    'linux-x86_64',
    'windows-x86_64',
  ]);
  for (const [platform, name] of [
    ['windows-x86_64', 'GitKitten_1.2.3_x64-setup.exe'],
    ['darwin-aarch64', 'GitKitten_aarch64.app.tar.gz'],
    ['linux-x86_64', 'GitKitten_1.2.3_amd64.AppImage'],
  ]) {
    assert.deepEqual(manifest.platforms[platform], {
      signature: `signed:${name}.sig`,
      url: `https://github.com/example/GitKitten/releases/download/v1.2.3/${name}`,
    });
  }
});

test('missing updater or signature for any platform prevents publication', () => {
  for (const asset of fixture().assets.filter((a) => !/\.dmg|\.deb/.test(a.name))) {
    const release = fixture();
    release.assets = release.assets.filter((a) => a.name !== asset.name);
    assert.throws(() => build(release), /Missing signed update/);
  }
  assert.throws(() => build(fixture(), () => ' \n'), /Empty signature/);
});

test('paused Intel Mac assets are excluded even if present in a reused draft', () => {
  const release = fixture();
  release.assets.push(
    { name: 'GitKitten_x64.app.tar.gz' },
    { name: 'GitKitten_x64.app.tar.gz.sig' },
  );
  assert.equal(build(release).platforms['darwin-x86_64'], undefined);
});

test('manual and release workflows build only the supported desktop targets', () => {
  for (const [file, job] of [
    ['build.yml', 'desktop'],
    ['release.yml', 'release'],
  ]) {
    const workflow = parse(
      readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8'),
    );
    assert.deepEqual(
      workflow.jobs[job].strategy.matrix.include.map(({ target }) => target).sort(),
      ['aarch64-apple-darwin', 'x86_64-pc-windows-msvc', 'x86_64-unknown-linux-gnu'],
    );
  }
});

test('wrong versions, published releases and duplicate assets are rejected', () => {
  assert.throws(() => build({ ...fixture(), tagName: 'v1.2.2' }), /matching draft/);
  assert.throws(() => build({ ...fixture(), isDraft: false }), /matching draft/);
  const release = fixture();
  release.assets.push(release.assets[0]);
  assert.throws(() => build(release), /Duplicate/);
  assert.throws(() => releaseManifest('v1.2.3-beta.1', 'example/GitKitten', fixture()), /stable/);
});

test('parallel uploads share a prepared draft and publish only after all builds pass', () => {
  const workflow = parse(
    readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8'),
  );
  assert.equal(workflow.jobs.release.needs, 'prepare');
  assert.equal(workflow.jobs.release.strategy['max-parallel'], 3);
  assert.equal(workflow.jobs.release.strategy['fail-fast'], false);
  assert.equal(workflow.jobs.publish.needs, 'release');
  assert.equal(workflow.jobs.publish.if, undefined);
  const packagers = workflow.jobs.release.steps.filter((step) =>
    step.uses?.startsWith('tauri-apps/'),
  );
  assert.equal(packagers.length, 2);
  for (const step of packagers) {
    assert.equal(step.with.includeUpdaterJson, false);
    assert.equal(step.with.releaseId, '${{ needs.prepare.outputs.release-id }}');
    assert.equal(step.with.tauriScript, 'npm run tauri');
  }
});
