import { common, createLowlight } from 'lowlight';
import type { RootContent } from 'hast';
import type { DiffLine } from './diff';
import type { TextRange } from './wordDiff';

const highlighter = createLowlight(common);
const MAX_HIGHLIGHT_LENGTH = 200_000;

export type SyntaxToken = string | { classes: string[]; children: SyntaxToken[] };
/** Split safe text tokens at the edges of marked ranges, retaining their syntax scopes. */
export function markSyntaxRanges(
  tokens: SyntaxToken[],
  ranges: TextRange[],
  classes: (range: TextRange) => string[] = () => ['word-change'],
): SyntaxToken[] {
  let offset = 0;
  const visit = (list: SyntaxToken[]): SyntaxToken[] =>
    list.flatMap((token): SyntaxToken[] => {
      if (typeof token !== 'string') return [{ ...token, children: visit(token.children) }];
      const start = offset;
      offset += token.length;
      const result: SyntaxToken[] = [];
      let cursor = 0;
      for (const range of ranges) {
        const [from, to] = range;
        const left = Math.max(0, from - start),
          right = Math.min(token.length, to - start);
        if (right <= left) continue;
        if (left > cursor) result.push(token.slice(cursor, left));
        result.push({ classes: classes(range), children: [token.slice(left, right)] });
        cursor = right;
      }
      if (cursor < token.length) result.push(token.slice(cursor));
      return result;
    });
  return ranges.length ? visit(tokens) : tokens;
}
export interface HighlightedDiffLine {
  old: SyntaxToken[];
  next: SyntaxToken[];
}

const languages: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  json: 'json',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'xml',
  htm: 'xml',
  xml: 'xml',
  svg: 'xml',
  vue: 'xml',
  svelte: 'xml',
  md: 'markdown',
  mdx: 'markdown',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'ini',
  ini: 'ini',
  py: 'python',
  rs: 'rust',
  go: 'go',
  java: 'java',
  cs: 'csharp',
  c: 'c',
  h: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  hpp: 'cpp',
  rb: 'ruby',
  php: 'php',
  swift: 'swift',
  kt: 'kotlin',
  kts: 'kotlin',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  sql: 'sql',
};

export function languageForFile(path: string): string | null {
  const name = path.replaceAll('\\', '/').split('/').pop()?.toLowerCase() || '';
  const language =
    name === 'dockerfile' || name.startsWith('dockerfile.')
      ? 'dockerfile'
      : name === 'makefile'
        ? 'makefile'
        : languages[name.split('.').pop() || ''];
  return language && highlighter.registered(language) ? language : null;
}

function convertNode(node: RootContent): SyntaxToken[] {
  if (node.type === 'text') return [node.value];
  if (node.type !== 'element') return [];
  const classNames = node.properties.className;
  return [
    {
      classes: Array.isArray(classNames) ? classNames.map(String) : [],
      children: node.children.flatMap(convertNode),
    },
  ];
}

/** Return tokens rather than HTML: repository contents always render as text. */
export function highlightSource(text: string, path: string): SyntaxToken[] {
  const language = languageForFile(path);
  if (!language || text.length > MAX_HIGHLIGHT_LENGTH) return [text];
  try {
    return highlighter.highlight(language, text).children.flatMap(convertNode);
  } catch {
    return [text];
  }
}

/** Highlight a Markdown code block by the language it names, such as `ts`. */
export function highlightCode(text: string, info: string): SyntaxToken[] {
  const name = info.trim().split(/\s+/)[0].toLowerCase();
  const language = languages[name] ?? name;
  if (!language || !highlighter.registered(language) || text.length > MAX_HIGHLIGHT_LENGTH)
    return [text];
  return highlighter.highlight(language, text).children.flatMap(convertNode);
}

// Carry token scopes across line breaks, including multiline strings/comments.
export function splitSyntaxLines(tokens: SyntaxToken[]): SyntaxToken[][] {
  const lines: SyntaxToken[][] = [[]];
  for (const token of tokens) {
    const parts =
      typeof token === 'string'
        ? token.split('\n').map((value) => [value] as SyntaxToken[])
        : splitSyntaxLines(token.children).map(
            (children) => [{ classes: token.classes, children }] as SyntaxToken[],
          );
    lines[lines.length - 1].push(...parts[0]);
    lines.push(...parts.slice(1));
  }
  return lines;
}

/** Highlight each hunk's old/new code separately, leaving diff headers neutral. */
export function highlightDiff(lines: DiffLine[], path: string): HighlightedDiffLine[] {
  const result = lines.map((line) => {
    const text = line.kind === 'header' ? line.text : line.text.slice(1);
    return { old: [text] as SyntaxToken[], next: [text] as SyntaxToken[] };
  });
  if (lines.reduce((length, line) => length + line.text.length, 0) > MAX_HIGHLIGHT_LENGTH)
    return result;

  for (let start = 0; start < lines.length; ) {
    if (lines[start].kind === 'header') {
      start++;
      continue;
    }
    let end = start;
    while (end < lines.length && lines[end].kind !== 'header') end++;
    for (const side of ['old', 'next'] as const) {
      const indices: number[] = [];
      for (let index = start; index < end; index++) {
        if (lines[index].kind !== (side === 'old' ? 'add' : 'remove')) indices.push(index);
      }
      const source = indices.map((index) => lines[index].text.slice(1)).join('\n');
      const highlighted = splitSyntaxLines(highlightSource(source, path));
      indices.forEach((index, offset) => {
        result[index][side] = highlighted[offset] || [''];
      });
    }
    start = end;
  }
  return result;
}
