/** Display-only annotations. Never used to build commit or resolution patches. */
import { changedWords, type TextRange } from './wordDiff';
export type MergeLineKind = 'added' | 'removed' | 'modified' | 'conflict';
export type MergeLineMarks = Record<number, MergeLineKind>;
export const mergeLineLabels: Record<MergeLineKind, string> = {
  added: 'Added',
  removed: 'Removed from base',
  modified: 'Modified',
  conflict: 'Overlapping or unresolved change',
};
export const mergeLineSymbols: Record<MergeLineKind, string> = {
  added: '+',
  removed: '−',
  modified: '~',
  conflict: '!',
};
interface Edit {
  from: number;
  to: number;
  start: number;
  end: number;
  text: string;
}
export interface MergeComparison {
  baseWords: Record<number, TextRange[]>;
  nextWords: Record<number, TextRange[]>;
  base: MergeLineMarks;
  next: MergeLineMarks;
  edits: Edit[];
  additions: number;
  deletions: number;
  coarse: boolean;
}
const linesOf = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** A bounded line comparison, trimming common ends before matching the middle. */
export function compareMergeLines(before: string, after: string): MergeComparison {
  const a = linesOf(before),
    b = linesOf(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length,
    endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const rows = endA - start,
    columns = endB - start;
  const coarse = rows > 0 && columns > 0 && (rows + 1) * (columns + 1) > 1_000_000;
  const edits: Edit[] = [];
  if (coarse || !rows || !columns) {
    if (rows || columns)
      edits.push({ from: start, to: endA, start, end: endB, text: b.slice(start, endB).join('') });
  } else {
    const width = columns + 1;
    const table = new Uint32Array((rows + 1) * width);
    for (let i = rows - 1; i >= 0; i--)
      for (let j = columns - 1; j >= 0; j--)
        table[i * width + j] =
          a[start + i] === b[start + j]
            ? table[(i + 1) * width + j + 1] + 1
            : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    let i = 0,
      j = 0;
    let edit: Edit | null = null;
    const flush = () => {
      if (edit) {
        edit.text = b.slice(edit.start, edit.end).join('');
        edits.push(edit);
        edit = null;
      }
    };
    while (i < rows || j < columns) {
      if (i < rows && j < columns && a[start + i] === b[start + j]) {
        flush();
        i++;
        j++;
      } else {
        edit ??= { from: start + i, to: start + i, start: start + j, end: start + j, text: '' };
        if (j < columns && (i === rows || table[i * width + j + 1] >= table[(i + 1) * width + j])) {
          j++;
          edit.end = start + j;
        } else {
          i++;
          edit.to = start + i;
        }
      }
    }
    flush();
  }
  const base: MergeLineMarks = {},
    next: MergeLineMarks = {};
  const baseWords: Record<number, TextRange[]> = {},
    nextWords: Record<number, TextRange[]> = {};
  let wordBudget = 500;
  let additions = 0,
    deletions = 0;
  for (const edit of edits) {
    for (let i = edit.from; i < edit.to; i++) base[i] = 'removed';
    for (let i = edit.start; i < edit.end; i++)
      next[i] = edit.to > edit.from ? 'modified' : 'added';
    additions += edit.end - edit.start;
    deletions += edit.to - edit.from;
    if (!coarse)
      for (let i = 0; i < Math.min(edit.to - edit.from, edit.end - edit.start, wordBudget); i++) {
        const words = changedWords(a[edit.from + i], b[edit.start + i]);
        baseWords[edit.from + i] = words.before;
        nextWords[edit.start + i] = words.after;
      }
    wordBudget = Math.max(0, wordBudget - Math.min(edit.to - edit.from, edit.end - edit.start));
  }
  return { base, next, edits, additions, deletions, coarse, baseWords, nextWords };
}

function overlaps(a: Edit, b: Edit) {
  if (a.from === a.to && b.from === b.to) return a.from === b.from;
  if (a.from === a.to) return a.from > b.from && a.from < b.to;
  if (b.from === b.to) return b.from > a.from && b.from < a.to;
  return Math.max(a.from, b.from) < Math.min(a.to, b.to);
}

/** Both sides are compared to the same base; identical edits are not conflicts. */
export function threeWayMarks(
  base: string | null,
  current: string | null,
  incoming: string | null,
) {
  const ours = base !== null && current !== null ? compareMergeLines(base, current) : null;
  const theirs = base !== null && incoming !== null ? compareMergeLines(base, incoming) : null;
  const baseMarks: MergeLineMarks = { ...ours?.base, ...theirs?.base };
  if (ours && theirs) {
    const conflicts = new Set<Edit>();
    // Edits are ordered by base line, so scan only overlapping ranges.
    let first = 0;
    for (const a of ours.edits) {
      while (first < theirs.edits.length && theirs.edits[first].to < a.from) first++;
      for (let j = first; j < theirs.edits.length && theirs.edits[j].from <= a.to; j++) {
        const b = theirs.edits[j];
        if (!overlaps(a, b) || (a.from === b.from && a.to === b.to && a.text === b.text)) continue;
        conflicts.add(a);
        conflicts.add(b);
      }
    }
    for (const [comparison, edits] of [
      [ours, ours.edits],
      [theirs, theirs.edits],
    ] as const) {
      for (const edit of edits)
        if (conflicts.has(edit)) {
          for (let i = edit.from; i < edit.to; i++) baseMarks[i] = 'conflict';
          for (let i = edit.start; i < edit.end; i++) comparison.next[i] = 'conflict';
        }
    }
  }
  return { base: baseMarks, current: ours, incoming: theirs };
}

/** Highlight the complete unresolved block, including malformed/open markers. */
export function unresolvedLineMarks(text: string): MergeLineMarks {
  const marks: MergeLineMarks = {};
  let active = false;
  linesOf(text).forEach((line, index) => {
    const start = /^<{7}(?:\s|$)/.test(line);
    const end = /^>{7}(?:\s|$)/.test(line);
    const marker = /^(?:={7}|\|{7})(?:\s|$)/.test(line);
    if (start) active = true;
    if (active || marker || end) marks[index] = 'conflict';
    if (end) active = false;
  });
  return marks;
}
