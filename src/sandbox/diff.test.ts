import { describe, expect, it } from 'vitest';
import { parseDiff } from '../diff';
import { selectableHunks, splitHunks } from '../diff';
import { hunks, lineCounts, merge3, patch, withoutHunks } from './diff';

const file = (n: number, edits: Record<number, string> = {}) =>
  Array.from({ length: n }, (_, i) => `${edits[i + 1] ?? `line ${i + 1}`}\n`).join('');

describe('sandbox diffs', () => {
  it('expands context and hides whitespace without changing the default patch', () => {
    const before = file(50);
    const after = file(50, { 25: 'changed' });
    const original = patch('cat', before, after);
    expect(original).not.toContain(' line 1\n');
    expect(patch('cat', before, after, 100000)).toContain(' line 1\n');
    expect(patch('cat', 'a b\n', 'a    b\n', 3, true)).toBe('');
    expect(patch('cat', 'a b\n', 'a    c\n', 3, true)).toContain('+a    c');
    expect(patch('cat', before, after)).toBe(original);
  });
  it('produces git-style patches the app can parse and split', () => {
    const before = file(30);
    const after = file(30, { 2: 'top', 28: 'bottom' });
    const text = patch('a.txt', before, after);
    expect(
      text.startsWith('diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,5 +1,5 @@\n'),
    ).toBe(true);
    expect(selectableHunks(text)).toHaveLength(2);
    const lines = parseDiff(text);
    expect(lines.find((line) => line.text === '+top')?.newLine).toBe(2);
    expect(lines.find((line) => line.text === '-line 28')?.oldLine).toBe(28);
  });

  it('marks new, deleted and newline-less files like git', () => {
    expect(patch('n.txt', null, 'a\nb\n')).toBe(
      'diff --git a/n.txt b/n.txt\nnew file mode 100644\n--- /dev/null\n+++ b/n.txt\n@@ -0,0 +1,2 @@\n+a\n+b\n',
    );
    expect(patch('d.txt', 'a\n', null)).toContain(
      'deleted file mode 100644\n--- a/d.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-a\n',
    );
    expect(patch('e.txt', 'a\n', 'a')).toBe(
      'diff --git a/e.txt b/e.txt\n--- a/e.txt\n+++ b/e.txt\n@@ -1 +1 @@\n-a\n+a\n\\ No newline at end of file\n',
    );
    expect(patch('same.txt', 'x\n', 'x\n')).toBe('');
    expect(lineCounts('a\nb\n', 'a\nc\nd\n')).toEqual({ additions: 2, deletions: 1 });
  });

  it('reverts excluded hunks by their exact text and refuses stale ones', () => {
    const before = file(30);
    const after = file(30, { 2: 'top', 28: 'bottom' });
    const [top, bottom] = hunks(before, after);
    expect(splitHunks(patch('a', before, after)).hunks).toEqual([top.text, bottom.text]);
    expect(withoutHunks(before, after, [bottom.text])).toBe(file(30, { 2: 'top' }));
    expect(withoutHunks(before, after, [])).toBe(after);
    expect(withoutHunks(before, after, [bottom.text.replace('bottom', 'gone')])).toBeNull();
  });

  it('leaves out single lines, keeping a kept original line in its pair’s place', () => {
    const before = 'one\ntwo\nthree\nfour\n';
    const after = 'one\nTWO\nTHREE\nfour\n';
    const [hunk] = hunks(before, after);
    const at = (line: string) => hunk.text.split('\n').indexOf(line);
    // Commit only two -> TWO, like the desktop backend does.
    expect(
      withoutHunks(before, after, [], [{ hunk: hunk.text, lines: [at('-three'), at('+THREE')] }]),
    ).toBe('one\nTWO\nthree\nfour\n');
    // Leaving out only an addition keeps the removal.
    expect(withoutHunks(before, after, [], [{ hunk: hunk.text, lines: [at('+THREE')] }])).toBe(
      'one\nTWO\nfour\n',
    );
    // Context lines and unknown positions are refused as stale.
    expect(withoutHunks(before, after, [], [{ hunk: hunk.text, lines: [at(' one')] }])).toBeNull();
    expect(withoutHunks(before, after, [], [{ hunk: hunk.text, lines: [99] }])).toBeNull();
  });
});

describe('sandbox merges', () => {
  const labels = { ours: 'HEAD', theirs: 'feature' };

  it('merges separate changes and keeps one-sided edits', () => {
    const base = file(20);
    expect(merge3(base, file(20, { 2: 'ours' }), file(20, { 18: 'theirs' }), labels)).toEqual({
      text: file(20, { 2: 'ours', 18: 'theirs' }),
      conflict: false,
    });
    expect(merge3(base, base, file(20, { 5: 'x' }), labels).text).toBe(file(20, { 5: 'x' }));
    expect(merge3(null, null, 'new\n', labels)).toEqual({ text: 'new\n', conflict: false });
  });

  it('marks overlapping changes and delete/modify as conflicts', () => {
    const merged = merge3(file(5), file(5, { 3: 'main' }), file(5, { 3: 'feature' }), labels);
    expect(merged.conflict).toBe(true);
    expect(merged.text).toBe(
      'line 1\nline 2\n<<<<<<< HEAD\nmain\n=======\nfeature\n>>>>>>> feature\nline 4\nline 5\n',
    );
    expect(merge3('a\n', 'b\n', null, labels)).toEqual({ text: 'b\n', conflict: true });
  });

  it('gives each overlap its own conflict and merges the changes between them', () => {
    const merged = merge3(
      file(20),
      file(20, { 2: 'main top', 18: 'main end' }),
      file(20, { 2: 'feature top', 10: 'feature middle', 18: 'feature end' }),
      labels,
    );
    expect(merged.conflict).toBe(true);
    expect(merged.text!.match(/^<{7} HEAD$/gm)).toHaveLength(2);
    expect(merged.text).toContain('line 9\nfeature middle\nline 11\n');
    expect(merged.text).toContain(
      '<<<<<<< HEAD\nmain top\n=======\nfeature top\n>>>>>>> feature\n',
    );
    // The same change on both sides is taken once.
    expect(merge3(file(5), file(5, { 3: 'same' }), file(5, { 3: 'same', 5: 'x' }), labels)).toEqual(
      {
        text: file(5, { 3: 'same', 5: 'x' }),
        conflict: false,
      },
    );
  });
});
