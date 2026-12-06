// Helpers for showing GitHub's Markdown as text and elements, never as HTML.
import type { GitHubRemote } from './github';

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  copy: '©',
};
export const decodeEntities = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (whole, decimal, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** Comments are for the author, such as a template's instructions. */
export const stripComments = (text: string) => text.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
/** The readable part of raw HTML: its text, with line breaks kept. */
export const htmlText = (html: string) =>
  decodeEntities(
    stripComments(html)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?[a-z][^>]*>/gi, ''),
  );
/** An `<img>` tag's address and description. */
export function htmlImage(html: string) {
  const tag = /<img\b[^>]*>/i.exec(html)?.[0];
  const attribute = (name: string) =>
    new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag ?? '');
  const source = attribute('src');
  if (!source) return null;
  const alt = attribute('alt');
  return {
    href: decodeEntities(source[1] ?? source[2]),
    alt: decodeEntities(alt?.[1] ?? alt?.[2] ?? ''),
  };
}

export const repositoryUrl = (remote: GitHubRemote) =>
  remote.webUrl ?? `https://github.com/${remote.owner}/${remote.repo}`;

/** A link's full web address, or null for anything that is not one. */
export function resolveLink(href: string, base: string): string | null {
  if (!href || href.startsWith('#')) return null;
  try {
    const url = new URL(decodeEntities(href), `${base}/`);
    const web = url.protocol === 'https:' || url.protocol === 'http:';
    return web && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export type TextPart = string | { text: string; url: string };
/** Plain text with `#12` and `@name` turned into links, as GitHub does. */
export function linkReferences(text: string, base: string): TextPart[] {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(
    /(?<![\w/&#@.-])(?:#(\d{1,10})|@([a-z\d](?:-?[a-z\d]){0,38}))(?![\w-])/gi,
  )) {
    if (match.index > end) parts.push(text.slice(end, match.index));
    parts.push({
      text: match[0],
      url: match[1] ? `${base}/issues/${match[1]}` : `${new URL(base).origin}/${match[2]}`,
    });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push(text.slice(end));
  return parts;
}
