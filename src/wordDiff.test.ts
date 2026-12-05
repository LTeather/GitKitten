import { expect, it } from 'vitest';
import { changedWords, mergeTextRanges } from './wordDiff';
import { highlightSource, markSyntaxRanges, type SyntaxToken } from './syntax';
const text = (tokens: SyntaxToken[]): string =>
  tokens.map((token) => (typeof token === 'string' ? token : text(token.children))).join('');
it('marks only changed words, preserving Unicode offsets and safe syntax text', () => {
  const a = 'const café = "🐈 old";',
    b = 'const café = "🐈 new";';
  const ranges = changedWords(a, b);
  expect(ranges.before.map(([s, e]) => a.slice(s, e))).toEqual(['old']);
  expect(ranges.after.map(([s, e]) => b.slice(s, e))).toEqual(['new']);
  const marked = markSyntaxRanges(highlightSource(b, 'cat.ts'), ranges.after);
  expect(text(marked)).toBe(b);
  expect(JSON.stringify(marked)).toContain('word-change');
  const html = '<img src=x onerror=alert(1)>';
  expect(text(markSyntaxRanges(highlightSource(html, 'unknown'), [[0, html.length]]))).toBe(html);
});
it('bounds expensive comparisons and merges overlapping display ranges', () => {
  expect(changedWords('x'.repeat(9000), 'y'.repeat(9000))).toEqual({ before: [], after: [] });
  expect(changedWords('a b '.repeat(100), 'c d '.repeat(100))).toEqual({ before: [], after: [] });
  expect(
    mergeTextRanges([
      [5, 9],
      [1, 3],
      [2, 6],
    ]),
  ).toEqual([[1, 9]]);
});
