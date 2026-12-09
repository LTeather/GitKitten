import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { versionFromTag } from './app-version.mjs';

/**
 * Build one complete manifest after every target has uploaded its signed assets.
 * `skipped` leaves platforms out on purpose (local releases only); CI never skips.
 */
export function releaseManifest(tag, repository, release, signature, skipped = []) {
  const version = versionFromTag(tag);
  if (!version) throw Error('Expected a stable version tag');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw Error('Invalid repository');
  if (release.tagName !== tag || !release.isDraft)
    throw Error('Expected the matching draft release');
  const expected = {
    'windows-x86_64': `GitKitten_${version}_x64-setup.exe`,
    'darwin-aarch64': 'GitKitten_aarch64.app.tar.gz',
    'linux-x86_64': `GitKitten_${version}_amd64.AppImage`,
  };
  for (const platform of skipped) {
    if (!Object.hasOwn(expected, platform)) throw Error(`Unknown platform ${platform}`);
    delete expected[platform];
  }
  if (!Object.keys(expected).length) throw Error('Expected at least one platform');
  const platforms = {};
  const names = new Set(release.assets.map((asset) => asset.name));
  if (names.size !== release.assets.length) throw Error('Duplicate release asset names');
  for (const [platform, name] of Object.entries(expected)) {
    if (!names.has(name) || !names.has(`${name}.sig`)) {
      throw Error(`Missing signed update for ${platform}`);
    }
    const signed = signature(`${name}.sig`).trim();
    if (!signed) throw Error(`Empty signature for ${platform}`);
    platforms[platform] = {
      signature: signed,
      url: `https://github.com/${repository}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`,
    };
  }
  return { version, notes: release.body ?? '', pub_date: new Date().toISOString(), platforms };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const tag = process.env.RELEASE_TAG;
  const repository = process.env.GH_REPO;
  if (!versionFromTag(tag)) throw Error('Expected a stable version tag');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) throw Error('Invalid repository');
  const gh = (args) => execFileSync('gh', args, { encoding: 'utf8' });
  const release = JSON.parse(gh(['release', 'view', tag, '--json', 'tagName,isDraft,body,assets']));
  const directory = 'release-metadata';
  mkdirSync(directory, { recursive: true });
  const manifest = releaseManifest(tag, repository, release, (name) => {
    gh(['release', 'download', tag, '--pattern', name, '--dir', directory, '--clobber']);
    return readFileSync(resolve(directory, name), 'utf8');
  });
  writeFileSync(resolve(directory, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}
