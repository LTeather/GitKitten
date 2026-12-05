import type { MergeComparison, MergeLineMarks } from './mergeDiff';
export interface CodeScroll {
  line: number;
  left: number;
  revision: number;
}
export function rangeStarts(marks: MergeLineMarks) {
  const lines = Object.keys(marks)
    .map(Number)
    .sort((a, b) => a - b);
  return lines.filter((line, index) => !index || line !== lines[index - 1] + 1);
}
/** Map corresponding lines through insertions/deletions without pretending the panes have equal lengths. */
export function correspondingLine(
  comparison: MergeComparison | null | undefined,
  line: number,
  toBase = false,
) {
  if (!comparison) return line;
  const whole = Math.floor(line),
    fraction = line - whole;
  let offset = 0;
  for (const edit of comparison.edits) {
    const from = toBase ? edit.start : edit.from,
      to = toBase ? edit.end : edit.to;
    const start = toBase ? edit.from : edit.start,
      end = toBase ? edit.to : edit.end;
    if (whole < from) break;
    if (whole < to || (from === to && whole === from))
      return start + Math.min(whole - from, Math.max(0, end - start - 1)) + fraction;
    offset += end - start - (to - from);
  }
  return Math.max(0, whole + offset + fraction);
}
