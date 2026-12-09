import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Stable release tags only, such as v0.2.0; prereleases never set the version.
 * A trailing L (v0.2.0L) marks a release built on local machines
 * (scripts/release-local.mjs): it names the same version, but the release
 * workflow ignores it.
 */
const STABLE_TAG = /^v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))L?$/;

/** The version a tag names, or null when it is not a stable release tag. */
export function versionFromTag(tag) {
  return STABLE_TAG.exec(tag ?? '')?.[1] ?? null;
}

/** Whether a stable tag marks a locally built release, which CI does not build. */
export const isLocalTag = (tag) => versionFromTag(tag) !== null && tag.endsWith('L');

const parts = (version) => version.split('.').map(Number);
/** Whether version `a` is higher than version `b`. */
export const newer = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

/** The highest stable version among `tags`, or null. */
export function latestVersion(tags) {
  let best = null;
  for (const tag of tags) {
    const version = versionFromTag(tag.trim());
    if (version && (!best || newer(version, best))) best = version;
  }
  return best;
}

function mergedTags(root) {
  return execFileSync('git', ['tag', '--merged', 'HEAD', '--list', 'v*'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).split(/\r?\n/);
}

/**
 * The app's version: the highest stable release tag in HEAD's history. Without
 * Git or tags (a source archive or a shallow CI checkout), package.json's
 * version, which the release workflow sets from the tag being released.
 */
export function appVersion(root, listTags = mergedTags) {
  try {
    const version = latestVersion(listTags(root));
    if (version) return version;
  } catch {
    // No Git, or not a repository: fall back to package.json.
  }
  return JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version;
}
