export interface ConflictBlock {
  kind: 'conflict';
  ours: string;
  /** Common ancestor text, present with diff3/zdiff3 conflict style. */
  base: string | null;
  theirs: string;
  oursLabel: string;
  theirsLabel: string;
  /** The original block including markers, used when it is left unresolved. */
  raw: string;
}
export type Segment = { kind: 'text'; text: string } | ConflictBlock;
export type Choice = 'ours' | 'theirs' | 'both';

const marker = (line: string, char: string) =>
  line.startsWith(char.repeat(7)) && /^(?:[ \r\n]|$)/.test(line.slice(7, 8));
const label = (line: string) =>
  line
    .slice(8)
    .replace(/\r?\n$/, '')
    .trim();

/**
 * Split a conflicted file into plain text and conflict blocks. Line endings are
 * kept exactly. Returns null for nested or unterminated markers, which can only
 * be edited by hand.
 */
export function parseConflicts(text: string): Segment[] | null {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const segments: Segment[] = [];
  let plain = '';
  let block: ConflictBlock | null = null;
  let part: 'ours' | 'base' | 'theirs' = 'ours';
  for (const line of lines) {
    if (!block) {
      if (marker(line, '<')) {
        if (plain) segments.push({ kind: 'text', text: plain });
        plain = '';
        block = {
          kind: 'conflict',
          ours: '',
          base: null,
          theirs: '',
          oursLabel: label(line),
          theirsLabel: '',
          raw: line,
        };
        part = 'ours';
      } else if (marker(line, '=') || marker(line, '>') || marker(line, '|')) {
        return null;
      } else plain += line;
      continue;
    }
    block.raw += line;
    if (marker(line, '<')) return null;
    if (part === 'ours' && marker(line, '|')) {
      part = 'base';
      block.base = '';
    } else if (part !== 'theirs' && marker(line, '=')) part = 'theirs';
    else if (part === 'theirs' && marker(line, '>')) {
      block.theirsLabel = label(line);
      segments.push(block);
      block = null;
    } else if (part === 'base') block.base += line;
    else block[part] += line;
  }
  if (block) return null;
  if (plain) segments.push({ kind: 'text', text: plain });
  return segments;
}

export const conflictCount = (segments: Segment[]) =>
  segments.filter((segment) => segment.kind === 'conflict').length;

/** Rebuild the file; conflicts without a choice keep their original markers. */
export function applyChoices(segments: Segment[], choices: (Choice | undefined)[]): string {
  let index = 0;
  return segments
    .map((segment) => {
      if (segment.kind === 'text') return segment.text;
      const choice = choices[index++];
      if (choice === 'ours') return segment.ours;
      if (choice === 'theirs') return segment.theirs;
      if (choice === 'both') {
        const newline = segment.ours.includes('\r\n') ? '\r\n' : '\n';
        const gap = segment.ours && !segment.ours.endsWith('\n') ? newline : '';
        return segment.ours + gap + segment.theirs;
      }
      return segment.raw;
    })
    .join('');
}

/** True while any line still looks like a conflict marker. */
export const hasMarkers = (text: string) =>
  (text.match(/[^\n]*\n|[^\n]+$/g) ?? []).some(
    (line) => marker(line, '<') || marker(line, '=') || marker(line, '>'),
  );
