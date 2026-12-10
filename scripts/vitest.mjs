// Runs Vitest from a working directory whose Windows drive letter is upper case.
// A folder opened as `c:\…` (as VS Code may open it) makes Vitest load its own
// modules twice, as `c:\…` and `C:\…`, and every suite fails to find the runner.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const cli = join(cwd, 'node_modules', 'vitest', 'vitest.mjs');
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
