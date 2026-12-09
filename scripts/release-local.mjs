import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { isLocalTag, latestVersion, newer, versionFromTag } from './app-version.mjs';
import { releaseManifest } from './release-manifest.mjs';

/**
 * Releases from local machines, using a tag ending in L (v1.2.3L) that the release
 * workflow ignores; it still names version 1.2.3. `tag` creates and pushes that tag.
 * Each desktop target is built on its own OS (`windows`, `mac` or `linux`), which
 * uploads that target's signed update package to the tag's draft release; `publish`
 * then writes latest.json from all three, exactly as the workflow's publish job does.
 */

const BUMPS = ['major', 'minor', 'patch'];

/**
 * The version to tag: an explicit one (1.2.3, v1.2.3 or v1.2.3L), or the latest
 * released version raised by `major`, `minor` or `patch`. It must be higher than
 * every released version, or installed apps would never be offered it.
 */
export function nextVersion(request, latest) {
  let version;
  if (BUMPS.includes(request)) {
    if (!latest) throw Error(`There is no earlier release to raise; give a version such as 1.0.0.`);
    const [major, minor, patch] = latest.split('.').map(Number);
    version = {
      major: `${major + 1}.0.0`,
      minor: `${major}.${minor + 1}.0`,
      patch: `${major}.${minor}.${patch + 1}`,
    }[request];
  } else {
    version = versionFromTag(`v${(request ?? '').replace(/^v/, '')}`);
    if (!version) {
      const next = latest ? ` (the latest is ${latest})` : '';
      throw Error(`Give a version such as 1.2.3, or major, minor or patch${next}.`);
    }
  }
  if (latest && !newer(version, latest)) {
    throw Error(`${version} is not higher than the latest release, ${latest}.`);
  }
  return version;
}

/** Whether a release workflow skips local tags, so pushing one starts no Actions run. */
export function ignoresLocalTags(workflow) {
  const tags = parse(workflow)?.on?.push?.tags;
  return Array.isArray(tags) && tags.includes('!v*L');
}

/** The one local release tag among those at HEAD, or an error explaining what to tag. */
export function localReleaseTag(tags) {
  const local = tags.filter(isLocalTag);
  if (local.length === 1) return local[0];
  if (local.length > 1) throw Error(`HEAD has several local release tags: ${local.join(', ')}.`);
  const stable = tags.find((tag) => versionFromTag(tag));
  if (stable) {
    throw Error(`${stable} is released by GitHub Actions. Tag ${stable}L to release locally.`);
  }
  throw Error('Tag this commit for a local release, such as v1.2.3L.');
}

/** The release targets, matching the matrix and asset names in release.yml. */
export const TARGETS = {
  windows: {
    platform: 'win32',
    arch: 'x64',
    target: 'x86_64-pc-windows-msvc',
    bundles: 'nsis',
    assets: (version) => [{ from: `nsis/GitKitten_${version}_x64-setup.exe`, updater: true }],
  },
  mac: {
    platform: 'darwin',
    arch: 'arm64',
    target: 'aarch64-apple-darwin',
    bundles: 'app,dmg',
    assets: (version) => [
      { from: 'macos/GitKitten.app.tar.gz', name: 'GitKitten_aarch64.app.tar.gz', updater: true },
      { from: `dmg/GitKitten_${version}_aarch64.dmg` },
    ],
  },
  linux: {
    platform: 'linux',
    arch: 'x64',
    target: 'x86_64-unknown-linux-gnu',
    bundles: 'appimage,deb',
    assets: (version) => [
      { from: `appimage/GitKitten_${version}_amd64.AppImage`, updater: true },
      { from: `deb/GitKitten_${version}_amd64.deb` },
    ],
  },
};

const SYSTEMS = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };

/** The named release target, or an error when this machine cannot build it. */
export function hostTarget(name, platform, arch) {
  const target = Object.hasOwn(TARGETS, name) ? TARGETS[name] : null;
  if (!target) throw Error(`Choose a release target: ${Object.keys(TARGETS).join(', ')}.`);
  if (target.platform !== platform) {
    throw Error(
      `The ${name} release is built on ${SYSTEMS[target.platform]}; ` +
        `this machine runs ${SYSTEMS[platform] ?? platform}.`,
    );
  }
  if (target.arch !== arch) {
    throw Error(`The ${name} release is built on ${target.arch}; this machine is ${arch}.`);
  }
  return { name, ...target };
}

/**
 * The files to upload for a target, named as the update manifest expects. An updater
 * package also brings its signature. Every file must come from this build, so a stale
 * package from an earlier one (the Mac archive has no version in its name) is refused.
 */
export function releaseFiles(target, version, bundleRoot, startedAt, stat = statSync) {
  const files = [];
  for (const asset of target.assets(version)) {
    const name = asset.name ?? asset.from.split('/').pop();
    const pairs = [[asset.from, name]];
    if (asset.updater) pairs.push([`${asset.from}.sig`, `${name}.sig`]);
    for (const [from, as] of pairs) {
      const path = join(bundleRoot, ...from.split('/'));
      let modified;
      try {
        modified = stat(path).mtimeMs;
      } catch {
        throw Error(`The build did not produce ${from}.`);
      }
      if (modified < startedAt) throw Error(`${from} is left over from an earlier build.`);
      files.push({ path, name: as });
    }
  }
  return files;
}

/** owner/repo from the updater endpoint, so assets go where installed apps look. */
export function updaterRepository(config) {
  const endpoint = config?.plugins?.updater?.endpoints?.[0] ?? '';
  const match = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/releases\//.exec(endpoint);
  if (!match) throw Error('The updater endpoint is not a GitHub release download.');
  return match[1];
}

/** The commit a remote tag names, from `git ls-remote` output, peeling annotated tags. */
export function remoteTagCommit(lsRemote, tag) {
  const refs = new Map(
    lsRemote
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => line.split('\t').reverse()),
  );
  return refs.get(`refs/tags/${tag}^{}`) ?? refs.get(`refs/tags/${tag}`) ?? null;
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  }).trim();
}

function step(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(`${command} ${args.join(' ')} failed.`);
}

function gh(args, options) {
  try {
    return run('gh', args, options);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw Error('Install the GitHub CLI (https://cli.github.com) and run `gh auth login`.');
    }
    throw Error(error.stderr?.trim() || error.message);
  }
}

/** The stable tag at HEAD; the checkout must be clean and match the pushed tag. */
function releaseTag() {
  if (run('git', ['status', '--porcelain'])) {
    throw Error('Commit or stash your changes first: the build must match the tag.');
  }
  const head = run('git', ['rev-parse', 'HEAD']);
  const tag = localReleaseTag(
    run('git', ['tag', '--points-at', 'HEAD', '--list', 'v*']).split(/\r?\n/),
  );
  const remote = remoteTagCommit(run('git', ['ls-remote', 'origin', `refs/tags/${tag}*`]), tag);
  if (remote !== head) throw Error(`Push ${tag} to origin first: git push origin ${tag}`);
  return tag;
}

/** Tags HEAD for a local release and pushes only that tag. */
function createTag(request) {
  if (run('git', ['status', '--porcelain'])) {
    throw Error('Commit or stash your changes first: the release must match the tag.');
  }
  // GitHub reads the workflow at the tagged commit: without the filter, Actions would run.
  if (!ignoresLocalTags(run('git', ['show', 'HEAD:.github/workflows/release.yml']))) {
    throw Error(
      "This commit's release workflow would build a local tag. Tag a commit that includes " +
        "the '!v*L' filter in .github/workflows/release.yml.",
    );
  }
  console.log('Fetching tags from origin');
  run('git', ['fetch', '--quiet', '--tags', 'origin']);
  if (!run('git', ['branch', '--remotes', '--contains', 'HEAD'])) {
    throw Error('Push this commit first, so the release is built from published history.');
  }
  const latest = latestVersion(run('git', ['tag', '--list', 'v*']).split(/\r?\n/));
  const version = nextVersion(request, latest);
  const tag = `v${version}L`;
  if (run('git', ['tag', '--list', tag, `v${version}`])) throw Error(`${tag} already exists.`);

  run('git', ['tag', '--annotate', tag, '--message', `GitKitten ${version}`]);
  try {
    step('git', ['push', 'origin', `refs/tags/${tag}`]);
  } catch (error) {
    // Leave nothing behind, so the same command can simply be run again.
    run('git', ['tag', '--delete', tag]);
    throw error;
  }
  console.log(`Pushed ${tag}. Next, on each machine: npm run release:windows / mac / linux`);
}

/** The tag's release, created as a draft with generated notes when it is missing. */
function draftRelease(repository, tag) {
  const env = { ...process.env, GH_REPO: repository, RELEASE_TAG: tag };
  let release;
  try {
    release = JSON.parse(gh(['release', 'view', tag, '--json', 'isDraft'], { env }));
  } catch {
    const notes = mkdtempSync(join(tmpdir(), 'gitkitten-notes-'));
    const file = join(notes, 'notes.md');
    try {
      // Notes are a convenience: never hold the release back for them.
      try {
        step(process.execPath, [join(root, 'scripts/release-notes.mjs'), file], { env });
      } catch {
        console.warn('Could not write release notes; the release starts without them.');
      }
      // The title shows the version, without the local marker.
      const title = `GitKitten v${versionFromTag(tag)}`;
      const source = existsSync(file) ? ['--notes-file', file] : ['--notes', ''];
      gh(['release', 'create', tag, '--verify-tag', '--draft', '--title', title, ...source], {
        env,
      });
    } finally {
      rmSync(notes, { recursive: true, force: true });
    }
    release = JSON.parse(gh(['release', 'view', tag, '--json', 'isDraft'], { env }));
  }
  if (!release.isDraft) throw Error(`Refusing to change the published release ${tag}.`);
  return env;
}

/** The updater public key, which must match the one CI releases use. */
function updaterKey() {
  const keyFile = process.env.TAURI_SIGNING_PRIVATE_KEY_PATH?.trim();
  if (!process.env.TAURI_SIGNING_PRIVATE_KEY && keyFile) {
    try {
      // Tauri reads the key from the environment, which the build inherits.
      process.env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(keyFile, 'utf8').trim();
    } catch {
      throw Error(`Could not read the updater key at ${keyFile}.`);
    }
  }
  if (!process.env.TAURI_SIGNING_PRIVATE_KEY) {
    throw Error(
      'Set TAURI_SIGNING_PRIVATE_KEY_PATH (and TAURI_SIGNING_PRIVATE_KEY_PASSWORD) in ' +
        '.env, copied from .env.example, to the updater key the release ' +
        'workflow uses.',
    );
  }
  let shared = '';
  try {
    shared = gh(['variable', 'get', 'GITKITTEN_UPDATER_PUBLIC_KEY']);
  } catch {
    // Without access to the variable, rely on the environment alone.
  }
  const local = process.env.GITKITTEN_UPDATER_PUBLIC_KEY?.trim() ?? '';
  if (local && shared && local !== shared) {
    throw Error('GITKITTEN_UPDATER_PUBLIC_KEY differs from the repository variable.');
  }
  const key = local || shared;
  if (!key) throw Error('Set GITKITTEN_UPDATER_PUBLIC_KEY to the contents of the .pub file.');
  return key;
}

function build(name, options) {
  const config = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
  const repository = updaterRepository(config);
  const target = hostTarget(name, process.platform, process.arch);
  const tag = releaseTag();
  const version = versionFromTag(tag);
  const pubkey = updaterKey();

  if (!options.has('--skip-checks')) {
    // Fixed arguments only; Windows needs a shell to start npm.
    step('npm', ['run', 'check'], { shell: process.platform === 'win32' });
    step(process.execPath, ['--test', 'scripts/*.test.mjs']);
  }
  const env = draftRelease(repository, tag);

  // Updater settings are passed for this build only, leaving tauri.conf.json unchanged.
  const updater = JSON.stringify({
    bundle: { createUpdaterArtifacts: true },
    plugins: { updater: { pubkey } },
  });
  const startedAt = Date.now() - 1000;
  console.log(`Building GitKitten ${version} for ${target.name}`);
  step(process.execPath, [
    join(root, 'scripts/tauri.mjs'),
    'build',
    '--target',
    target.target,
    '--bundles',
    target.bundles,
    '--config',
    updater,
    '--',
    '--locked',
  ]);

  const bundleRoot = join(root, 'src-tauri/target', target.target, 'release/bundle');
  const files = releaseFiles(target, version, bundleRoot, startedAt);
  const staging = mkdtempSync(join(tmpdir(), 'gitkitten-release-'));
  try {
    const upload = files.map(({ path, name }) => {
      const copy = join(staging, name);
      copyFileSync(path, copy);
      return copy;
    });
    gh(['release', 'upload', tag, ...upload, '--clobber'], { env });
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  console.log(`Uploaded ${files.map(({ name }) => name).join(', ')} to the ${tag} draft.`);
}

function publish(options) {
  const config = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
  const repository = updaterRepository(config);
  const tag = releaseTag();
  const env = { ...process.env, GH_REPO: repository, RELEASE_TAG: tag };
  const release = JSON.parse(gh(['release', 'view', tag, '--json', 'isDraft'], { env }));
  if (!release.isDraft) throw Error(`${tag} is already published.`);

  // The manifest refuses unless every platform not skipped has a signed update.
  const skipped = options.has('--skip-linux') ? ['linux-x86_64'] : [];
  const work = mkdtempSync(join(tmpdir(), 'gitkitten-manifest-'));
  try {
    const draft = JSON.parse(
      gh(['release', 'view', tag, '--json', 'tagName,isDraft,body,assets'], { env }),
    );
    const manifest = releaseManifest(
      tag,
      repository,
      draft,
      (name) => {
        gh(['release', 'download', tag, '--pattern', name, '--dir', work, '--clobber'], { env });
        return readFileSync(join(work, name), 'utf8');
      },
      skipped,
    );
    const file = join(work, 'latest.json');
    writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
    gh(['release', 'upload', tag, file, '--clobber'], { env });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  gh(['release', 'edit', tag, '--draft=false', '--latest'], { env });
  console.log(`Published ${tag}. Installed apps will offer it at their next update check.`);
  if (skipped.length) {
    console.warn(
      'Linux was skipped: this release has no Linux download, and Linux copies will ' +
        'report that they could not check for updates until a release includes Linux.',
    );
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Local release settings; variables already set in the shell take precedence.
  const settings = join(root, '.env');
  if (existsSync(settings)) process.loadEnvFile(settings);
  const [command, ...rest] = process.argv.slice(2);
  const options = new Set(rest);
  try {
    if (Object.hasOwn(TARGETS, command ?? '')) build(command, options);
    else if (command === 'publish') publish(options);
    else if (command === 'tag') createTag(rest[0]);
    else {
      console.error(
        'Usage: node scripts/release-local.mjs tag VERSION|major|minor|patch | ' +
          'windows|mac|linux [--skip-checks] | publish [--skip-linux]',
      );
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
