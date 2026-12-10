// Line diffs, unified patches and three-way merges for the browser sandbox.
// Output follows `git diff` closely enough for the app's own diff parsing.

type Op = { kind: ' ' | '-' | '+'; text: string };
export interface Hunk {
  /** Exact hunk text from its `@@` line, as the app identifies hunks. */
  text: string;
  /** Range of ops (inclusive start, exclusive end) the hunk covers. */
  from: number;
  to: number;
}

const CONTEXT = 3;

/** Lines including their terminator, so a missing final newline is a change too. */
export const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** The line-by-line edit from `before` to `after`, as kept, removed or added lines. */
export function lineOps(before: string, after: string): { kind: ' ' | '-' | '+'; text: string }[] {
  return ops(before, after);
}

function ops(before: string, after: string, ignoreWhitespace = false): Op[] {
  const equal = (a: string, b: string) =>
    ignoreWhitespace ? a.replace(/[^\S\n]/g, '') === b.replace(/[^\S\n]/g, '') : a === b;
  const a = lines(before);
  const b = lines(after);
  // Trim the shared prefix and suffix, then run an LCS table on the middle.
  let start = 0;
  while (start < a.length && start < b.length && equal(a[start], b[start])) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && equal(a[endA - 1], b[endB - 1])) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const middle: Op[] = [];
  if (midA.length * midB.length > 4_000_000) {
    midA.forEach((text) => middle.push({ kind: '-', text }));
    midB.forEach((text) => middle.push({ kind: '+', text }));
  } else {
    const table = Array.from({ length: midA.length + 1 }, () => new Uint32Array(midB.length + 1));
    for (let i = midA.length - 1; i >= 0; i--)
      for (let j = midB.length - 1; j >= 0; j--)
        table[i][j] = equal(midA[i], midB[j])
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < midA.length || j < midB.length) {
      if (i < midA.length && j < midB.length && equal(midA[i], midB[j])) {
        middle.push({ kind: ' ', text: midA[i] });
        i++;
        j++;
      } else if (j < midB.length && (i === midA.length || table[i][j + 1] >= table[i + 1][j])) {
        middle.push({ kind: '+', text: midB[j++] });
      } else {
        middle.push({ kind: '-', text: midA[i++] });
      }
    }
    // Show removals before additions within each change, like Git.
    for (let k = 0; k < middle.length; ) {
      if (middle[k].kind === ' ') {
        k++;
        continue;
      }
      let end = k;
      while (end < middle.length && middle[end].kind !== ' ') end++;
      const block = middle.slice(k, end);
      middle.splice(
        k,
        block.length,
        ...block.filter((op) => op.kind === '-'),
        ...block.filter((op) => op.kind === '+'),
      );
      k = end;
    }
  }
  return [
    ...a.slice(0, start).map((text) => ({ kind: ' ' as const, text })),
    ...middle,
    ...a.slice(endA).map((text) => ({ kind: ' ' as const, text })),
  ];
}

const range = (start: number, count: number) =>
  count === 1 ? `${start}` : `${count === 0 ? start - 1 : start},${count}`;
const render = (op: Op) =>
  op.kind +
  (op.text.endsWith('\n') ? op.text.slice(0, -1) : `${op.text}\n\\ No newline at end of file`);

function build(all: Op[], context = CONTEXT): Hunk[] {
  const changed = all.flatMap((op, index) => (op.kind === ' ' ? [] : [index]));
  const groups: [number, number][] = [];
  for (const index of changed) {
    const from = Math.max(0, index - context);
    const to = Math.min(all.length, index + context + 1);
    const last = groups.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else groups.push([from, to]);
  }
  return groups.map(([from, to]) => {
    let oldLine = 1;
    let newLine = 1;
    for (const op of all.slice(0, from)) {
      if (op.kind !== '+') oldLine++;
      if (op.kind !== '-') newLine++;
    }
    const body = all.slice(from, to);
    const oldCount = body.filter((op) => op.kind !== '+').length;
    const newCount = body.filter((op) => op.kind !== '-').length;
    const header = `@@ -${range(oldLine, oldCount)} +${range(newLine, newCount)} @@`;
    return { text: [header, ...body.map(render)].join('\n'), from, to };
  });
}

export function hunks(before: string, after: string): Hunk[] {
  return build(ops(before, after));
}

/** A `git diff`-style patch for one file; null content means the file is absent. */
export function patch(
  path: string,
  before: string | null,
  after: string | null,
  context = CONTEXT,
  ignoreWhitespace = false,
): string {
  if (before === after) return '';
  const header = [`diff --git a/${path} b/${path}`];
  if (before === null) header.push('new file mode 100644', '--- /dev/null', `+++ b/${path}`);
  else if (after === null)
    header.push('deleted file mode 100644', `--- a/${path}`, '+++ /dev/null');
  else header.push(`--- a/${path}`, `+++ b/${path}`);
  const body = build(ops(before ?? '', after ?? '', ignoreWhitespace), context).map(
    (hunk) => hunk.text,
  );
  if (!body.length) return '';
  return `${[...header, ...body].join('\n')}\n`;
}

/** Hunks only, as GitHub's pull request file API returns them. */
export const githubPatch = (before: string | null, after: string | null) =>
  hunks(before ?? '', after ?? '')
    .map((hunk) => hunk.text)
    .join('\n');

/** Binary sample files are stored as data URLs; Git counts no lines for them. */
export const isBinaryContent = (text: string | null) => !!text?.startsWith('data:');

export function lineCounts(before: string | null, after: string | null) {
  if (isBinaryContent(before) || isBinaryContent(after)) return {};
  const all = ops(before ?? '', after ?? '');
  return {
    additions: all.filter((op) => op.kind === '+').length,
    deletions: all.filter((op) => op.kind === '-').length,
  };
}

/** `after` with the listed hunks reverted to `before`. Null when a hunk no longer exists. */
export function withoutHunks(
  before: string,
  after: string,
  exclude: string[],
  lines: { hunk: string; lines: number[] }[] = [],
): string | null {
  const all = ops(before, after);
  const list = build(all);
  const named = [...exclude, ...lines.map((item) => item.hunk)];
  if (named.some((text) => !list.some((hunk) => hunk.text === text))) return null;
  // Ops to keep as they were in `before`: every change of a left-out hunk, and
  // the left-out lines of others. Lines count from the `@@` line (0), and a
  // change without a final newline takes two lines, as `render` writes it.
  const reverted = new Set<number>();
  for (const hunk of list) {
    if (exclude.includes(hunk.text)) {
      for (let i = hunk.from; i < hunk.to; i++) reverted.add(i);
      continue;
    }
    const chosen = lines.filter((item) => item.hunk === hunk.text).flatMap((item) => item.lines);
    if (!chosen.length) continue;
    const opAt = new Map<number, number>();
    let offset = 1;
    for (let i = hunk.from; i < hunk.to; i++) {
      opAt.set(offset, i);
      offset += all[i].text.endsWith('\n') ? 1 : 2;
    }
    for (const line of chosen) {
      const index = opAt.get(line);
      if (index === undefined || all[index].kind === ' ') return null;
      reverted.add(index);
    }
  }
  // Within each block of changes, pair the n-th removal with the n-th addition
  // so a kept original line stays where its pair was, as the backend does.
  const out: string[] = [];
  for (let i = 0; i < all.length; ) {
    if (all[i].kind === ' ') {
      out.push(all[i++].text);
      continue;
    }
    const removed: number[] = [];
    const added: number[] = [];
    for (; i < all.length && all[i].kind !== ' '; i++)
      (all[i].kind === '-' ? removed : added).push(i);
    for (let pair = 0; pair < Math.max(removed.length, added.length); pair++) {
      if (pair < removed.length && reverted.has(removed[pair])) out.push(all[removed[pair]].text);
      if (pair < added.length && !reverted.has(added[pair])) out.push(all[added[pair]].text);
    }
  }
  return out.join('');
}

/**
 * Three-way merge of one file. A null side means the file is deleted there.
 * Overlapping changes become one conflict block with Git's markers.
 */
export function merge3(
  base: string | null,
  ours: string | null,
  theirs: string | null,
  labels: { ours: string; theirs: string },
): { text: string | null; conflict: boolean } {
  if (ours === theirs) return { text: ours, conflict: false };
  if (ours === base) return { text: theirs, conflict: false };
  if (theirs === base) return { text: ours, conflict: false };
  if (ours === null || theirs === null) return { text: ours ?? theirs, conflict: true };
  const b = lines(base ?? '');
  const o = lines(ours);
  const t = lines(theirs);
  // Lines shared by all three at the start and end merge cleanly; the middle
  // merges cleanly when only one side touched it.
  let start = 0;
  while (
    start < o.length &&
    start < t.length &&
    start < b.length &&
    o[start] === t[start] &&
    o[start] === b[start]
  )
    start++;
  let end = 0;
  while (
    end < o.length - start &&
    end < t.length - start &&
    end < b.length - start &&
    o[o.length - 1 - end] === t[t.length - 1 - end] &&
    o[o.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const mid = (list: string[]) => list.slice(start, list.length - end).join('');
  const [midBase, midOurs, midTheirs] = [mid(b), mid(o), mid(t)];
  const head = o.slice(0, start).join('');
  const tail = o.slice(o.length - end).join('');
  if (midOurs === midBase) return { text: head + midTheirs + tail, conflict: false };
  if (midTheirs === midBase) return { text: head + midOurs + tail, conflict: false };
  // Like Git, changes far apart merge cleanly and each overlap is a conflict of its own.
  const merged = mergeHunks(midBase, midOurs, midTheirs, labels);
  return { text: head + merged.text + tail, conflict: merged.conflict };
}

/**
 * Each side's changes applied to the base. Changes from both sides that overlap
 * or touch become one conflict block, with markers around just that stretch;
 * the same change made on both sides is taken once.
 */
function mergeHunks(
  base: string,
  ours: string,
  theirs: string,
  labels: { ours: string; theirs: string },
): { text: string; conflict: boolean } {
  type Region = { from: number; to: number; text: string; side: 'ours' | 'theirs' };
  const regions = (after: string, side: Region['side']) => {
    const result: Region[] = [];
    let line = 0;
    let current: Region | null = null;
    for (const op of ops(base, after)) {
      if (op.kind === ' ') {
        if (current) result.push(current);
        current = null;
        line++;
        continue;
      }
      current ??= { from: line, to: line, text: '', side };
      if (op.kind === '-') current.to = ++line;
      else current.text += op.text;
    }
    if (current) result.push(current);
    return result;
  };
  const all = [...regions(ours, 'ours'), ...regions(theirs, 'theirs')].sort(
    (x, y) => x.from - y.from || x.to - y.to,
  );
  const clusters: { from: number; to: number; items: Region[] }[] = [];
  for (const region of all) {
    const last = clusters.at(-1);
    if (last && region.from <= last.to) {
      last.items.push(region);
      last.to = Math.max(last.to, region.to);
    } else clusters.push({ from: region.from, to: region.to, items: [region] });
  }
  const baseLines = lines(base);
  const ensure = (text: string) => (text && !text.endsWith('\n') ? `${text}\n` : text);
  let out = '';
  let line = 0;
  let conflict = false;
  for (const cluster of clusters) {
    /** The cluster's stretch of the base with one side's changes in it. */
    const side = (name: Region['side']) => {
      let text = '';
      let at = cluster.from;
      for (const region of cluster.items.filter((item) => item.side === name)) {
        text += baseLines.slice(at, region.from).join('') + region.text;
        at = region.to;
      }
      return text + baseLines.slice(at, cluster.to).join('');
    };
    out += baseLines.slice(line, cluster.from).join('');
    const [mine, others] = [side('ours'), side('theirs')];
    const sides = new Set(cluster.items.map((item) => item.side));
    if (sides.size === 1) out += sides.has('ours') ? mine : others;
    else if (mine === others) out += mine;
    else {
      conflict = true;
      out += `<<<<<<< ${labels.ours}\n${ensure(mine)}=======\n${ensure(others)}>>>>>>> ${labels.theirs}\n`;
    }
    line = cluster.to;
  }
  return { text: out + baseLines.slice(line).join(''), conflict };
}
