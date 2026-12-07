import { expect, it } from 'vitest';
import {
  changeLines,
  exclusionRequest,
  lineInNewFile,
  parseDiff,
  selectableHunks,
  splitDiff,
  splitHunks,
} from './diff';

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

it('splits hunks exactly like the Rust side, including no-newline markers', () => {
  const { header, hunks } = splitHunks(
    'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n@@ -9 +9 @@\n-c\n+d\n\\ No newline at end of file\n',
  );
  expect(header).toBe('diff --git a/x b/x\n--- a/x\n+++ b/x');
  expect(hunks).toEqual([
    '@@ -1 +1 @@\n-a\n+b',
    '@@ -9 +9 @@\n-c\n+d\n\\ No newline at end of file',
  ]);
});

it('offers hunk and line choice for modified files, even with a single hunk', () => {
  const two = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n@@ -9 +9 @@\n-c\n+d\n';
  expect(selectableHunks(two)).toHaveLength(2);
  expect(selectableHunks('--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n')).toEqual([
    '@@ -1 +1 @@\n-a\n+b',
  ]);
  expect(selectableHunks(two.replace('--- a/x', 'new file mode 100644\n--- /dev/null'))).toBeNull();
  expect(selectableHunks(two.replace('--- a/x', 'deleted file mode 100644\n--- a/x'))).toBeNull();
});

it('numbers change lines from the @@ line and builds commit exclusions', () => {
  const hunk = '@@ -1,4 +1,4 @@\n one\n-two\n+TWO\n three\n\\ No newline at end of file';
  expect(changeLines(hunk)).toEqual([2, 3]);
  const other = '@@ -9 +9 @@\n-c\n+d';
  expect(exclusionRequest('x', { [hunk]: [3], [other]: [1, 2] })).toEqual({
    path: 'x',
    exclude: [other],
    lines: [{ hunk, lines: [3] }],
  });
  // With no partial hunks, the request keeps its original shape.
  expect(exclusionRequest('x', { [other]: [2, 1] })).toEqual({ path: 'x', exclude: [other] });
});

it('does not turn the trailing newline into a numbered empty line', () => {
  const lines = parseDiff('@@ -0,0 +1,2 @@\n+one\n+two\n');
  expect(lines.map((line) => line.text)).toEqual(['@@ -0,0 +1,2 @@', '+one', '+two']);
  expect(lines.at(-1)?.newLine).toBe(2);
});

it('finds where any line is in the new file', () => {
  const lines = parseDiff(
    '@@ -1,4 +1,3 @@\n one\n-two\n-three\n+3\n four\n@@ -9,2 +8,1 @@\n nine\n-ten\n@@ -20,1 +18,0 @@\n-gone\n',
  );
  const at = (text: string) => lineInNewFile(lines, lines.find((line) => line.text === text)!);
  expect([' one', '-two', '-three', '+3', ' four'].map(at)).toEqual([1, 2, 2, 2, 3]);
  // The last line of a hunk has only the one before it.
  expect(at('-ten')).toBe(8);
  expect(at('-gone')).toBeNull();
  expect(lineInNewFile(lines, lines[0])).toBeNull();
});
