import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The same rules as the desktop app's Generate notes (src-tauri/src/github/releases.rs).
export const COMMIT_LIMIT = 300;

/** Whether GitHub's notes already list changes, such as merged pull requests. */
export const listsChanges = (body) =>
  body.split('\n').some((line) => line.startsWith('* ') || line.startsWith('- '));

/** The tag GitHub compared against, from its closing `compare/A...B` link. */
export function previousTag(body) {
  const at = body.lastIndexOf('/compare/');
  if (at < 0) return null;
  const link = body.slice(at + '/compare/'.length);
  const end = link.indexOf('...');
  if (end < 0) return null;
  let tag;
  try {
    tag = decodeURIComponent(link.slice(0, end));
  } catch {
    return null;
  }
  return validTag(tag) ? tag : null;
}

export const validTag = (tag) =>
  tag.length > 0 &&
  tag.length <= 255 &&
  !tag.startsWith('-') &&
  !tag.startsWith('/') &&
  !tag.endsWith('/') &&
  !tag.includes('..') &&
  !/[\s\p{Cc}~^:?*[\\]/u.test(tag);

/** One line per commit, from `git log --format=%H%x1f%s` output, oldest first. */
export const commitLines = (log) =>
  log
    .split('\n')
    .map((line) => line.split('\x1f'))
    .filter(([sha, subject]) => /^[0-9a-f]{40,64}$/.test(sha) && subject?.trim())
    .map(([sha, subject]) => `* ${subject.trim()} (${sha.slice(0, 7)})`);

/** GitHub's notes with the commits listed above its changelog link. */
export function withCommits(body, lines, more) {
  if (!lines.length) return null;
  let text = `## What's Changed\n${lines.join('\n')}`;
  if (more > 0) text += `\n* …and ${more} more commit${more === 1 ? '' : 's'}`;
  const rest = body.trim();
  return rest ? `${text}\n\n${rest}` : text;
}

/** Notes for `tag`: GitHub's, or the commits since the previous release. */
export function releaseNotes(body, tag, git) {
  if (listsChanges(body)) return body;
  const base = previousTag(body);
  if (!base || !validTag(tag)) return body;
  try {
    // Both must be tags in this checkout; anything else keeps GitHub's notes.
    for (const name of [base, tag]) git(['rev-parse', '--verify', `refs/tags/${name}^{commit}`]);
    const range = `refs/tags/${base}..refs/tags/${tag}`;
    const log = git(['log', '--reverse', '--no-merges', '--format=%H%x1f%s', range, '--']);
    const lines = commitLines(log);
    return withCommits(body, lines.slice(0, COMMIT_LIMIT), lines.length - COMMIT_LIMIT) ?? body;
  } catch {
    return body;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [output] = process.argv.slice(2);
  const repository = process.env.GH_REPO;
  const tag = process.env.RELEASE_TAG;
  if (!output || !/^[\w.-]+\/[\w.-]+$/.test(repository ?? '') || !validTag(tag ?? '')) {
    throw Error('Usage: GH_REPO=owner/repo RELEASE_TAG=tag node scripts/release-notes.mjs FILE');
  }
  const generated = JSON.parse(
    execFileSync(
      'gh',
      ['api', '-X', 'POST', `repos/${repository}/releases/generate-notes`, '-f', `tag_name=${tag}`],
      { encoding: 'utf8' },
    ),
  );
  const git = (args) =>
    execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  writeFileSync(output, releaseNotes(generated.body ?? '', tag, git));
}
