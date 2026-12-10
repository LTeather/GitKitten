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
/**
 * How one conflict is settled: one side, both in either order, or `custom` text
 * typed for this conflict alone.
 */
export type Choice = 'ours' | 'theirs' | 'both' | 'theirsFirst' | 'custom';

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

/** Two sides one after the other, with a line break between them if the first lacks one. */
function joined(first: string, second: string) {
  const newline = first.includes('\r\n') || second.includes('\r\n') ? '\r\n' : '\n';
  const gap = first && !first.endsWith('\n') ? newline : '';
  return first + gap + second;
}

/** The text one conflict becomes; its original markers while it has no choice. */
export function resolvedText(block: ConflictBlock, choice?: Choice, edit?: string): string {
  if (choice === 'ours') return block.ours;
  if (choice === 'theirs') return block.theirs;
  if (choice === 'both') return joined(block.ours, block.theirs);
  if (choice === 'theirsFirst') return joined(block.theirs, block.ours);
  if (choice === 'custom') return edit ?? block.raw;
  return block.raw;
}

/** Rebuild the file; conflicts without a choice keep their original markers. */
export function applyChoices(
  segments: Segment[],
  choices: (Choice | undefined)[],
  edits: (string | undefined)[] = [],
): string {
  let index = 0;
  return segments
    .map((segment) => {
      if (segment.kind === 'text') return segment.text;
      const at = index++;
      return resolvedText(segment, choices[at], edits[at]);
    })
    .join('');
}

/** A conflict counts as settled once chosen, unless its own edit still has markers. */
export const isSettled = (choice?: Choice, edit?: string) =>
  !!choice && !(choice === 'custom' && hasMarkers(edit ?? ''));

/**
 * Which side is which, in words: during a rebase "current" is the branch being
 * rebased onto and "incoming" is the user's own commit, the reverse of a merge.
 */
export function sidesExplained(
  operation: string | null | undefined,
  branch: string,
  incoming: string,
): string {
  const yours = branch && branch !== 'HEAD' ? `${branch}, your branch` : 'your checked-out commit';
  const theirs = incoming ? ` (${incoming})` : '';
  switch (operation) {
    case 'merge':
      return `Current is ${yours}. Incoming is the branch being merged in${theirs}.`;
    case 'rebase':
      return `Current is the branch you are rebasing onto. Incoming is your own commit being replayed on top of it${theirs}.`;
    case 'cherry-pick':
      return `Current is ${yours}. Incoming is the commit being copied onto it${theirs}.`;
    case 'revert':
      return `Current is ${yours}. Incoming undoes the commit being reverted${theirs}.`;
    default:
      return `Current is the version in your working tree. Incoming is the change being applied${theirs}.`;
  }
}

/** True while any line still looks like a conflict marker. */
export const hasMarkers = (text: string) =>
  (text.match(/[^\n]*\n|[^\n]+$/g) ?? []).some(
    (line) => marker(line, '<') || marker(line, '=') || marker(line, '>'),
  );

const VIEW_KEY = 'gitkitten.conflictView';
/** The conflict editor view last used on this device; three-way at first. */
export function rememberedThreeWay(): boolean {
  try {
    return localStorage.getItem(VIEW_KEY) !== 'choices';
  } catch {
    return true;
  }
}
export function rememberThreeWay(threeWay: boolean) {
  try {
    localStorage.setItem(VIEW_KEY, threeWay ? 'three-way' : 'choices');
  } catch {
    // Without storage the choice lasts until the editor closes.
  }
}
