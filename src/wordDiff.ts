export type TextRange = [number, number];
export interface WordChanges {
  before: TextRange[];
  after: TextRange[];
}
export function mergeTextRanges(ranges: TextRange[]) {
  const result: TextRange[] = [];
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = result.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else result.push([start, end]);
  }
  return result;
}
const words = (text: string) =>
  [...text.matchAll(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu)].map((match) => ({
    text: match[0],
    start: match.index!,
    end: match.index! + match[0].length,
  }));
/** Small, bounded word comparisons. Long lines retain line-level highlighting. */
export function changedWords(before: string, after: string): WordChanges {
  if (before === after || before.length + after.length > 8192) return { before: [], after: [] };
  const a = words(before),
    b = words(after),
    width = b.length + 1;
  if ((a.length + 1) * width > 16384) return { before: [], after: [] };
  const table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i * width + j] =
        a[i].text === b[j].text
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
  const result: WordChanges = { before: [], after: [] };
  const add = (ranges: TextRange[], start: number, end: number) => {
    const last = ranges.at(-1);
    if (last && last[1] === start) last[1] = end;
    else ranges.push([start, end]);
  };
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i].text === b[j].text) {
      i++;
      j++;
    } else if (
      j < b.length &&
      (i === a.length || table[i * width + j + 1] >= table[(i + 1) * width + j])
    ) {
      add(result.after, b[j].start, b[j].end);
      j++;
    } else {
      add(result.before, a[i].start, a[i].end);
      i++;
    }
  }
  return result;
}
