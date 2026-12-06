import { expect, it } from 'vitest';
import { decodeEntities, htmlImage, htmlText, linkReferences, resolveLink } from './markdown';

const base = 'https://github.com/kitten/cat';

it('reads raw HTML as text', () => {
  expect(decodeEntities('a &lt;b&gt; &amp;&#39;&#x41; &unknown;')).toBe("a <b> &'A &unknown;");
  expect(htmlText('<!-- hidden --><details><summary>More</summary><br/>x</details>')).toBe(
    'More\nx',
  );
  expect(htmlText('<script>alert(1)</script>')).toBe('alert(1)');
  expect(htmlImage('<img width="3" alt="Board" src="https://x.test/a.png">')).toEqual({
    href: 'https://x.test/a.png',
    alt: 'Board',
  });
  expect(htmlImage('<b>')).toBeNull();
});
it('only resolves web links', () => {
  expect(resolveLink('https://example.com/a', base)).toBe('https://example.com/a');
  expect(resolveLink('pull/3', base)).toBe(`${base}/pull/3`);
  for (const href of [
    'javascript:alert(1)',
    'file:///etc/passwd',
    'mailto:a@b.c',
    '#top',
    'https://github.com@evil.test/',
    '',
  ])
    expect(resolveLink(href, base)).toBeNull();
});
it('links issue numbers and names, but not look-alikes', () => {
  expect(linkReferences('Fixes #12, thanks @tabby-cat.', base)).toEqual([
    'Fixes ',
    { text: '#12', url: `${base}/issues/12` },
    ', thanks ',
    { text: '@tabby-cat', url: 'https://github.com/tabby-cat' },
    '.',
  ]);
  for (const text of ['me@example.com', 'abc#12', '#12a', 'path/@scope'])
    expect(linkReferences(text, base)).toEqual([text]);
});
