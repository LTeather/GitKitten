export interface DiffLine {
  text: string;
  kind: 'add' | 'remove' | 'context' | 'header';
  oldLine: number | null;
  newLine: number | null;
}

/** Parse unified hunks without guessing line numbers from diff header lines. */
export function parseDiff(text: string): DiffLine[] {
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;
  // A diff ends with a newline; splitting it must not invent an empty last line.
  const rows = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n');
  return rows.map((text) => {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      inHunk = true;
    }
    if (hunk || !inHunk || text.startsWith('\\'))
      return { text, kind: 'header', oldLine: null, newLine: null };
    if (text.startsWith('+')) return { text, kind: 'add', oldLine: null, newLine: newLine++ };
    if (text.startsWith('-')) return { text, kind: 'remove', oldLine: oldLine++, newLine: null };
    return { text, kind: 'context', oldLine: oldLine++, newLine: newLine++ };
  });
}

/**
 * Where a diff line is in the new version of the file. A removed line is not there,
 * so it counts as the line that follows it, or else the one before. Null when the
 * new version has no lines nearby, as for a deleted file.
 */
export function lineInNewFile(lines: DiffLine[], line: DiffLine): number | null {
  if (line.kind === 'header') return null;
  const at = lines.indexOf(line);
  for (const by of [1, -1])
    for (let i = at; lines[i] && !lines[i].text.startsWith('@@ '); i += by)
      if (lines[i].newLine !== null) return lines[i].newLine;
  return null;
}

export function splitDiff(lines: DiffLine[]): { left: DiffLine | null; right: DiffLine | null }[] {
  const rows: { left: DiffLine | null; right: DiffLine | null }[] = [];
  for (let i = 0; i < lines.length; ) {
    if (lines[i].kind === 'remove' || lines[i].kind === 'add') {
      const removed: DiffLine[] = [];
      const added: DiffLine[] = [];
      while (i < lines.length && lines[i].kind === 'remove') removed.push(lines[i++]);
      while (i < lines.length && lines[i].kind === 'add') added.push(lines[i++]);
      for (let j = 0; j < Math.max(removed.length, added.length); j++)
        rows.push({ left: removed[j] || null, right: added[j] || null });
    } else {
      rows.push({ left: lines[i], right: lines[i] });
      i++;
    }
  }
  return rows;
}

/**
 * Split a unified diff into its file header and hunks. Each hunk runs from its
 * `@@` line to the next one, joined with `\n`; the Rust side splits identically,
 * so these strings identify hunks in commit requests.
 */
export function splitHunks(text: string): { header: string; hunks: string[] } {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const header: string[] = [];
  const hunks: string[][] = [];
  for (const line of lines) {
    if (line.startsWith('@@ ')) hunks.push([line]);
    else if (hunks.length) hunks[hunks.length - 1].push(line);
    else header.push(line);
  }
  return { header: header.join('\n'), hunks: hunks.map((hunk) => hunk.join('\n')) };
}

/**
 * Hunks whose changes can be chosen hunk by hunk or line by line, or null when
 * only the whole file can be committed (new, deleted or binary files).
 */
export function selectableHunks(text: string): string[] | null {
  const { header, hunks } = splitHunks(text);
  const whole = header
    .split('\n')
    .some(
      (line) =>
        line.startsWith('new file mode') ||
        line.startsWith('deleted file mode') ||
        line.startsWith('Binary files '),
    );
  return hunks.length && !whole ? hunks : null;
}

/** Positions of a hunk's added and removed lines; its `@@` line is 0. */
export function changeLines(hunk: string): number[] {
  return hunk
    .split('\n')
    .flatMap((line, index) => (index > 0 && /^[+-]/.test(line) ? [index] : []));
}

/** What to leave out of one file, per hunk: positions of excluded change lines. */
export type LineExclusions = Record<string, number[]>;

/**
 * The commit request for one partly selected file: hunks left out entirely,
 * and lines left out of hunks that are otherwise included.
 */
export function exclusionRequest(path: string, excluded: LineExclusions) {
  const exclude: string[] = [];
  const lines: { hunk: string; lines: number[] }[] = [];
  for (const [hunk, offsets] of Object.entries(excluded)) {
    if (!offsets.length) continue;
    if (offsets.length >= changeLines(hunk).length) exclude.push(hunk);
    else lines.push({ hunk, lines: [...offsets].sort((a, b) => a - b) });
  }
  return { path, exclude, ...(lines.length ? { lines } : {}) };
}
