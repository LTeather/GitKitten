import type { TextRange } from './wordDiff';

export interface FoundText {
  /** Index of the searched line. */
  line: number;
  range: TextRange;
}
/** Enough to step through; counting further would only slow typing down. */
export const FIND_LIMIT = 5000;

/** Every place `query` occurs, taken literally and ignoring case. */
export function findText(lines: string[], query: string): FoundText[] {
  if (!query) return [];
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const found: FoundText[] = [];
  for (let line = 0; line < lines.length; line++)
    for (const match of lines[line].matchAll(pattern)) {
      found.push({ line, range: [match.index, match.index + match[0].length] });
      if (found.length >= FIND_LIMIT) return found;
    }
  return found;
}

/** The next position in a list of `count`, going round at either end. */
export const step = (position: number | null, by: 1 | -1, count: number) =>
  position === null ? (by > 0 ? 0 : count - 1) : (position + by + count) % count;

/** Runs of `true`, as [start, end) rows: the blocks of changes in a diff. */
export function changeBlocks(changed: boolean[]): [number, number][] {
  const blocks: [number, number][] = [];
  changed.forEach((value, row) => {
    if (!value) return;
    const last = blocks.at(-1);
    if (last?.[1] === row) last[1] = row + 1;
    else blocks.push([row, row + 1]);
  });
  return blocks;
}
