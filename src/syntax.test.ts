import { describe, expect, it } from 'vitest';
import { parseDiff } from './diff';
import {
  highlightDiff,
  highlightSource,
  languageForFile,
  splitSyntaxLines,
  type SyntaxToken,
} from './syntax';

const textOf = (tokens: SyntaxToken[]): string =>
  tokens.map((token) => (typeof token === 'string' ? token : textOf(token.children))).join('');
const classesOf = (tokens: SyntaxToken[]): string[] =>
  tokens.flatMap((token) =>
    typeof token === 'string' ? [] : [...token.classes, ...classesOf(token.children)],
  );

describe('preview syntax highlighting', () => {
  it('recognizes TSX paths and preserves markup as text tokens', () => {
    expect(languageForFile('src\\Panel.TSX')).toBe('typescript');
    const source =
      'import React from "react";\nexport const Panel = () => <section className="panel">Hello</section>;';
    const tokens = highlightSource(source, 'Panel.tsx');
    expect(textOf(tokens)).toBe(source);
    expect(classesOf(tokens)).toContain('hljs-keyword');
    expect(classesOf(tokens)).toContain('hljs-string');
    expect(classesOf(tokens)).toContain('hljs-tag');
  });

  it('carries multiline comment scopes across diff lines on each side', () => {
    const lines = parseDiff(
      '@@ -1,4 +1,4 @@\n /*\n-old explanation\n+new explanation\n  */\n const value = 1;',
    );
    const tokens = highlightDiff(lines, 'example.ts');
    expect(classesOf(tokens[2].old)).toContain('hljs-comment');
    expect(classesOf(tokens[3].next)).toContain('hljs-comment');
    expect(textOf(tokens[2].old)).toBe('old explanation');
    expect(textOf(tokens[3].next)).toBe('new explanation');
    expect(classesOf(tokens[5].next)).toContain('hljs-keyword');
  });

  it('keeps unknown and large files readable and preserves blank lines', () => {
    const source = '<img src=x onerror="doNotExecute()">\n\n';
    expect(highlightSource(source, 'notes.unknown')).toEqual([source]);
    expect(splitSyntaxLines(highlightSource(source, 'notes.unknown')).map(textOf)).toEqual([
      '<img src=x onerror="doNotExecute()">',
      '',
      '',
    ]);
    const large = 'const value = 1;\n'.repeat(15000);
    expect(highlightSource(large, 'large.ts')).toEqual([large]);
  });
});
