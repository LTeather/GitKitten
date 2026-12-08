import type { CoAuthor } from './coauthors';

/** An issue, pull request or person that can be named in a message. */
export interface Suggestion {
  /** How to credit this person as a co-author, when GitHub gives them an address. */
  author?: CoAuthor;
  /** What is written after `#` or `@`. */
  value: string;
  /** Shown beside it, such as an issue's title. */
  label: string;
}
export interface Token {
  /** `author` is an entry in a list of co-authors, which has no sign before it. */
  kind: '#' | '@' | 'author';
  query: string;
  /** Where the `#` or `@` is, or where the co-author starts. */
  start: number;
}

const LIMIT = 6;

/** The `#12` or `@name` being typed right before the caret. */
export function tokenAt(text: string, caret: number): Token | null {
  const match = /(?:^|[\s(,])([#@])([\w-]{0,39})$/.exec(text.slice(0, caret));
  if (!match) return null;
  const query = match[2];
  return { kind: match[1] as Token['kind'], query, start: caret - query.length - 1 };
}

/** The best matches, those starting with what was typed first. */
export function matching(items: Suggestion[], query: string): Suggestion[] {
  const text = query.toLowerCase();
  const starts = (item: Suggestion) => item.value.toLowerCase().startsWith(text);
  const found = [
    ...items.filter(starts),
    ...items.filter((item) => !starts(item) && item.label.toLowerCase().includes(text)),
  ];
  // Nothing to add once it is written in full.
  if (found.length === 1 && found[0].value.toLowerCase() === text) return [];
  return found.slice(0, LIMIT);
}

/** Put a suggestion in place of what was typed; the caret goes after it. */
export function complete(text: string, token: Token, caret: number, item: Suggestion) {
  const before = `${text.slice(0, token.start)}${token.kind}${item.value}`;
  const after = text.slice(caret);
  const space = /^\s/.test(after) ? '' : ' ';
  return { text: before + space + after, caret: before.length + 1 };
}

/** Names containing the query, with or without an `@`; those starting with it first. */
export function matchingNames(names: string[], query: string): string[] {
  const text = query.trim().replace(/^@/, '').toLowerCase();
  const found = names.filter((name) => name.toLowerCase().includes(text));
  const starts = (name: string) => name.toLowerCase().startsWith(text);
  return [...found.filter(starts), ...found.filter((name) => !starts(name))];
}
