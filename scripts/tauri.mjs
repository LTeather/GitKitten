import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appVersion } from './app-version.mjs';

/**
 * Runs the Tauri CLI. Builds and dev runs get the app version from the latest
 * release tag (see app-version.mjs), so the native app matches the frontend.
 */
export function tauriArgs(args, version) {
  const [command, ...rest] = args;
  if (command !== 'build' && command !== 'dev') return args;
  return [command, '--config', JSON.stringify({ version }), ...rest];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const cli = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js');
  const args = tauriArgs(process.argv.slice(2), appVersion(root));
  const result = spawnSync(process.execPath, [cli, ...args], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
