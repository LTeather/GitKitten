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
