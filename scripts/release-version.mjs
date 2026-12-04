import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function prepareRelease(root, tag) {
  // Stable tags only: prereleases must not reach the stable update feed.
  const match = /^v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(tag || '');
  if (!match) throw new Error('Use a stable version tag such as v0.2.0.');
  const version = match[1];
  const files = new Map();
  for (const name of ['package.json', 'package-lock.json', 'src-tauri/tauri.conf.json']) {
    const data = JSON.parse(readFileSync(resolve(root, name), 'utf8'));
    data.version = version;
    if (name === 'package-lock.json') data.packages[''].version = version;
    files.set(name, `${JSON.stringify(data, null, 2)}\n`);
  }
  const cargo = readFileSync(resolve(root, 'src-tauri/Cargo.toml'), 'utf8');
  const lock = readFileSync(resolve(root, 'src-tauri/Cargo.lock'), 'utf8');
  const packageVersion = /(\[package\][\s\S]*?\nversion = ")[^"]+(".*)/;
  const lockVersion = /(\[\[package\]\]\r?\nname = "gitkitten"\r?\nversion = ")[^"]+(".*)/;
  if (!packageVersion.test(cargo) || !lockVersion.test(lock)) {
    throw new Error('Could not locate the GitKitten package version in Cargo files.');
  }
  files.set(
    'src-tauri/Cargo.toml',
    cargo.replace(packageVersion, (_, before, after) => `${before}${version}${after}`),
  );
  files.set(
    'src-tauri/Cargo.lock',
    lock.replace(lockVersion, (_, before, after) => `${before}${version}${after}`),
  );
  for (const [name, contents] of files) writeFileSync(resolve(root, name), contents);
  return version;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`Preparing GitKitten ${prepareRelease(process.cwd(), process.env.GITHUB_REF_NAME)}`);
}
