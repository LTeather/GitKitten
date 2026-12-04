import { expect, it } from 'vitest';
import { parseDiff, splitDiff } from './diff';

it('numbers lines per hunk and aligns replacements in split mode', () => {
  const lines = parseDiff(
    '--- a/cat\n+++ b/cat\n@@ -4,2 +4,3 @@\n old\n-before\n+after\n+extra\n@@ -20 +21 @@\n-last\n+new',
  );
  expect(lines.find((line) => line.text === '-before')?.oldLine).toBe(5);
  expect(lines.find((line) => line.text === '+extra')?.newLine).toBe(6);
  expect(lines.find((line) => line.text === '+new')?.newLine).toBe(21);
  const rows = splitDiff(lines);
  expect(rows.some((row) => row.left?.text === '-before' && row.right?.text === '+after')).toBe(
    true,
  );
  expect(rows.some((row) => row.left === null && row.right?.text === '+extra')).toBe(true);
});
