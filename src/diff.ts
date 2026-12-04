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
  return text.split('\n').map((text) => {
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
