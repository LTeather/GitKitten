// Disposable local Git data and deterministic frontend workloads. No network.
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { registerHooks } from 'node:module';
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier))
      return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});
const { layoutGraph } = await import('../src/graph.ts');
const { compareMergeLines } = await import('../src/mergeDiff.ts');
const { parseDiff } = await import('../src/diff.ts');
const { graphLanes, indexReferences, matchingCommits } = await import('../src/historyIndex.ts');

const report = {};
function measure(name, task, repeats = 3) {
  const samples = [];
  const memory = process.memoryUsage().heapUsed;
  let value;
  for (let i = 0; i < repeats; i++) {
    const start = performance.now();
    value = task();
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  report[name] = {
    medianMs: +samples[Math.floor(samples.length / 2)].toFixed(2),
    maxMs: +samples.at(-1).toFixed(2),
    heapDeltaMiB: +((process.memoryUsage().heapUsed - memory) / 1048576).toFixed(2),
  };
  return value;
}
const commits = Array.from({ length: 50000 }, (_, i) => ({
  oid: String(i),
  parents: i < 49999 ? [String(i + 1)] : [],
  author: 'Demo',
  email: 'demo@example.test',
  date: '2026-01-01',
  subject: `Commit ${i}`,
}));
const rows = measure('graph50000', () => layoutGraph(commits));
const refs = Array.from({ length: 10000 }, (_, i) => ({
  oid: String(i * 4),
  name: `refs/heads/branch-${i}`,
  current: false,
}));
measure('scrollPreparation50000', () => {
  if (!process.argv.includes('--baseline')) {
    const width = graphLanes(rows),
      index = indexReferences(refs),
      matches = matchingCommits(commits, 'commit 49');
    for (let page = 0; page < 30; page++)
      for (const commit of commits.slice(page * 50, page * 50 + 50)) {
        index.get(commit.oid);
        matches.has(commit.oid);
      }
    return width;
  }
  let width = 0;
  for (let page = 0; page < 30; page++) {
    width = Math.max(
      ...rows.map((row) => Math.max(row.before.length, row.after.length, row.lane + 1)),
    );
    for (const commit of commits.slice(page * 50, page * 50 + 50))
      refs.filter((ref) => ref.oid === commit.oid);
    commits.filter((c) => `${c.subject} ${c.author} ${c.oid}`.toLowerCase().includes('commit 49'));
  }
  return width;
});
const source = Array.from({ length: 50000 }, (_, i) => `export const value${i} = ${i};\n`).join('');
measure('mergeComparison50000', () =>
  compareMergeLines(source, source.replace('value25000', 'changed25000')),
);
const patch = `@@ -1,50000 +1,50000 @@\n${source
  .split('\n')
  .slice(0, -1)
  .map((line) => ` ${line}`)
  .join('\n')}\n`;
measure('parseDiff50000', () => parseDiff(patch));

const temporaryRoot = realpathSync(tmpdir());
const root = mkdtempSync(join(temporaryRoot, 'gitkitten-benchmark-'));
if (!root.startsWith(temporaryRoot + sep)) throw new Error('Unexpected benchmark location');
const git = (args, input) =>
  execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: root,
    input,
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
try {
  git(['init', '-b', 'main']);
  let stream = '';
  for (let i = 0; i < 10000; i++) {
    const message = `Commit ${i}\n`;
    stream += `commit refs/heads/main\ncommitter Demo <demo@example.test> ${1700000000 + i} +0000\ndata ${Buffer.byteLength(message)}\n${message}`;
    if (!i) stream += `M 100644 inline large.ts\ndata ${Buffer.byteLength(source)}\n${source}\n`;
    const readme = `Revision ${i}\n`;
    stream += `M 100644 inline README.md\ndata ${Buffer.byteLength(readme)}\n${readme}\n`;
  }
  git(['fast-import', '--quiet'], stream);
  git(['checkout', '-f', 'main']);
  measure('gitHistory10000', () =>
    git([
      'log',
      '--topo-order',
      '-z',
      '--format=%H%x00%P%x00%an%x00%ae%x00%aI%x00%s',
      '--max-count=50000',
      'HEAD',
      '--',
    ]),
  );
  measure('gitLiteralSearch10000', () =>
    git(['log', '--fixed-strings', '--grep=Commit 99', '--max-count=200', 'HEAD', '--']),
  );
  writeFileSync(join(root, 'large.ts'), source.replace('value25000', 'changed25000'));
  measure('gitWholeFileDiff50000', () =>
    git([
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--unified=100000',
      'HEAD',
      '--',
      ':(literal)large.ts',
    ]),
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log(
  JSON.stringify(
    { commits: 10000, frontendCommits: 50000, sourceLines: 50000, node: process.version, report },
    null,
    2,
  ),
);
