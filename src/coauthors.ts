import type { Token } from './suggest';

/** One co-author as Git trailers expect it: `Name <email>`. */
const CO_AUTHOR = /^[^<>,\n]+\s<[^<>\s@]+@[^<>\s]+>$/;

/** Split a comma- or line-separated list into valid and invalid co-authors. */
export function parseCoAuthors(text: string) {
  const entries = text
    .split(/[,\n]/)
    .map((entry) => entry.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  return {
    authors: entries.filter((entry) => CO_AUTHOR.test(entry)),
    invalid: entries.filter((entry) => !CO_AUTHOR.test(entry)),
  };
}

/**
 * Add `Co-authored-by:` trailers after a blank line, as GitHub reads them.
 * Authors already credited in the message are not repeated.
 */
export function withCoAuthors(message: string, authors: string[]) {
  const fresh = authors.filter(
    (author) => !message.toLowerCase().includes(`co-authored-by: ${author.toLowerCase()}`),
  );
  if (!fresh.length) return message;
  return `${message.trimEnd()}\n\n${fresh.map((author) => `Co-authored-by: ${author}`).join('\n')}`;
}

/** Someone who can be credited. */
export interface CoAuthor {
  name: string;
  email: string;
  avatar?: string | null;
}

/** Copilot's account on github.com. */
export const COPILOT: CoAuthor = {
  name: 'Copilot',
  email: '198982749+Copilot@users.noreply.github.com',
};

const SUGGESTED = 6;

/** Each author in the history once, the latest first. */
export function historyAuthors(commits: { author: string; email: string }[]): CoAuthor[] {
  const found = new Map<string, CoAuthor>();
  for (const { author, email } of commits) {
    const key = email.toLowerCase();
    if (!found.has(key)) found.set(key, { name: author, email });
  }
  return [...found.values()];
}

/**
 * The people who can still be added, each once. Someone may use several emails, so
 * the same GitHub picture also means the same person.
 */
export function otherPeople(people: CoAuthor[], excluded: Omit<CoAuthor, 'name'>[]): CoAuthor[] {
  const keys = ({ email, avatar }: Omit<CoAuthor, 'name'>) =>
    [email.toLowerCase(), avatar?.split('?')[0]].filter((key): key is string => !!key);
  const seen = new Set(excluded.flatMap(keys));
  return people.filter((person) => {
    const own = keys(person);
    if (!CO_AUTHOR.test(`${person.name} <${person.email}>`) || own.some((key) => seen.has(key)))
      return false;
    own.forEach((key) => seen.add(key));
    return true;
  });
}

/** The co-author being typed at the caret; null once it is written in full. */
export function coAuthorAt(text: string, caret: number): Token | null {
  const start = text.slice(0, caret).lastIndexOf(',') + 1;
  if (CO_AUTHOR.test(text.slice(start).split(',')[0].trim())) return null;
  return { kind: 'author', query: text.slice(start, caret).trim().replace(/^@/, ''), start };
}

/** People whose name starts with the query, then those with it in their name or email. */
export function matchingPeople(people: CoAuthor[], query: string): CoAuthor[] {
  const text = query.toLowerCase();
  const starts = (person: CoAuthor) => person.name.toLowerCase().startsWith(text);
  return [
    ...people.filter(starts),
    ...people.filter(
      (person) =>
        !starts(person) && `${person.name} <${person.email}>`.toLowerCase().includes(text),
    ),
  ].slice(0, SUGGESTED);
}

/** Put a person in place of the entry being typed, ready for another one. */
export function completeCoAuthor(text: string, token: Token, person: CoAuthor) {
  const comma = text.indexOf(',', token.start);
  const before = `${text.slice(0, token.start)}${token.start ? ' ' : ''}${person.name} <${person.email}>, `;
  const after = comma < 0 ? '' : text.slice(comma + 1).trimStart();
  return { text: before + after, caret: before.length };
}
