import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Recover only a Mac job that never acquired a runner. Actual build failures stay fatal.
export function recoveryRunner(jobs, primary) {
  for (const target of ['x86_64-pc-windows-msvc', 'x86_64-unknown-linux-gnu']) {
    const matches = jobs.filter((job) => job.name === `release-${target}`);
    if (matches.length !== 1 || matches[0].conclusion !== 'success') {
      throw Error(`Cannot recover: ${target} did not succeed`);
    }
  }
  const matches = jobs.filter((job) => job.name === 'release-aarch64-apple-darwin');
  if (matches.length !== 1) throw Error('Expected exactly one primary Mac job');
  const mac = matches[0];
  if (
    mac.status !== 'completed' ||
    !['failure', 'cancelled', 'timed_out'].includes(mac.conclusion) ||
    mac.runner_id !== 0 ||
    mac.runner_name ||
    !Array.isArray(mac.steps) ||
    mac.steps.length !== 0
  ) {
    throw Error('Cannot recover: Mac job is not an unstarted runner acquisition failure');
  }
  if (primary === 'macos-15') return 'macos-26';
  if (primary === 'macos-26' || primary === 'macos-latest') return 'macos-15';
  throw Error('Automatic fallback is only configured for standard macOS 15/26 ARM64 runners');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repository = process.env.GITHUB_REPOSITORY;
  const run = process.env.GITHUB_RUN_ID;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? '') || !/^\d+$/.test(run ?? '')) {
    throw Error('Expected a GitHub repository and run ID');
  }
  // Latest includes successful jobs retained when only failed jobs are re-run.
  const result = JSON.parse(
    execFileSync(
      'gh',
      ['api', `repos/${repository}/actions/runs/${run}/jobs?filter=latest&per_page=100`],
      {
        encoding: 'utf8',
      },
    ),
  );
  if (!Array.isArray(result.jobs) || result.total_count !== result.jobs.length) {
    throw Error('Incomplete job list; refusing automatic recovery');
  }
  const runner = recoveryRunner(result.jobs, process.env.PRIMARY_MACOS_RUNNER);
  appendFileSync(process.env.GITHUB_OUTPUT, `runner=${runner}\n`);
  console.log(
    `Mac runner never started; trying ${runner} once. Windows and Linux assets are retained.`,
  );
}
