import { describe, expect, it } from 'vitest';
import { newLines, suggestionPatch, withSuggestion } from './suggestions';

const patch = ['@@ -1,4 +1,5 @@', ' one', '-two', '+TWO', '+extra', ' three', ' four'].join('\n');

describe('suggested changes', () => {
  it('starts a suggestion from the line', () => {
    expect(withSuggestion('', 'const a = 1;')).toBe('```suggestion\nconst a = 1;\n```');
    expect(withSuggestion('Nit: ', 'x')).toBe('Nit:\n\n```suggestion\nx\n```');
  });
  it('reads the new side of a patch', () => {
    expect([...newLines(patch)]).toEqual([
      [1, 'one'],
      [2, 'TWO'],
      [3, 'extra'],
      [4, 'three'],
      [5, 'four'],
    ]);
  });
  it('makes a patch with the lines around as context', () => {
    expect(suggestionPatch('src/a.ts', newLines(patch), 2, ['Two', 'and a half'])).toBe(
      [
        'diff --git a/src/a.ts b/src/a.ts',
        '--- a/src/a.ts',
        '+++ b/src/a.ts',
        '@@ -1,5 +1,6 @@',
        ' one',
        '-TWO',
        '+Two',
        '+and a half',
        ' extra',
        ' three',
        ' four',
        '',
      ].join('\n'),
    );
    // Removing the line altogether.
    expect(suggestionPatch('a', newLines(patch), 5, [])).toContain('@@ -2,4 +2,3 @@');
  });
  it('refuses lines it cannot place or names it cannot write', () => {
    const lines = newLines(patch);
    expect(suggestionPatch('a', lines, 9, ['x'])).toBeNull();
    expect(suggestionPatch('a', new Map([[1, 'only']]), 1, ['x'])).toBeNull();
    expect(suggestionPatch('a"b', lines, 2, ['x'])).toBeNull();
    expect(suggestionPatch('/etc/x', lines, 2, ['x'])).toBeNull();
  });
});
