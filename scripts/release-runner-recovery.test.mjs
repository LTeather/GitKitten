import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recoveryRunner } from './release-runner-recovery.mjs';

function fixture() {
  return [
    { name: 'release-x86_64-pc-windows-msvc', conclusion: 'success' },
    { name: 'release-x86_64-unknown-linux-gnu', conclusion: 'success' },
    {
      name: 'release-aarch64-apple-darwin',
      status: 'completed',
      conclusion: 'cancelled',
      runner_id: 0,
      runner_name: '',
      steps: [],
    },
  ];
}

test('unstarted Mac jobs get one alternative standard ARM64 image', () => {
  assert.equal(recoveryRunner(fixture(), 'macos-15'), 'macos-26');
  assert.equal(recoveryRunner(fixture(), 'macos-26'), 'macos-15');
  assert.equal(recoveryRunner(fixture(), 'macos-latest'), 'macos-15');
  assert.throws(() => recoveryRunner(fixture(), 'custom-runner'), /standard/);
});

test('real build failures, incomplete metadata and jobs still queued cannot trigger fallback', () => {
  for (const patch of [
    { runner_id: 42 },
    { runner_name: 'GitHub Actions 123' },
    { steps: [{ name: 'Compile', conclusion: 'failure' }] },
    { steps: undefined },
    { runner_id: undefined },
    { status: 'queued' },
    { conclusion: 'success' },
    { conclusion: 'skipped' },
  ]) {
    const jobs = fixture();
    Object.assign(jobs[2], patch);
    assert.throws(() => recoveryRunner(jobs, 'macos-15'), /not an unstarted/);
  }
});

test('Windows and Linux must both succeed, with exactly one job per target', () => {
  for (const index of [0, 1]) {
    const jobs = fixture();
    jobs[index].conclusion = 'failure';
    assert.throws(() => recoveryRunner(jobs, 'macos-15'), /did not succeed/);
    assert.throws(() =>
      recoveryRunner(
        fixture().filter((_, i) => i !== index),
        'macos-15',
      ),
    );
  }
  assert.throws(() => recoveryRunner([...fixture(), fixture()[2]], 'macos-15'), /exactly one/);
  assert.throws(() => recoveryRunner([...fixture(), fixture()[0]], 'macos-15'), /did not succeed/);
});
