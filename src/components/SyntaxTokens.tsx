import { useMemo } from 'react';
import { markSyntaxRanges, type SyntaxToken } from '../syntax';
import type { TextRange } from '../wordDiff';

/** Where searched text occurs in one line, and which of those is the current one. */
export interface FoundRanges {
  ranges: TextRange[];
  current?: TextRange;
}

export function SyntaxTokens({
  tokens,
  ranges,
  found,
}: {
  tokens: SyntaxToken[];
  ranges?: TextRange[];
  found?: FoundRanges;
}) {
  const { ranges: matches, current } = found ?? {};
  const marked = useMemo(() => {
    const words = ranges ? markSyntaxRanges(tokens, ranges) : tokens;
    return matches
      ? markSyntaxRanges(words, matches, (range) =>
          range === current ? ['find-match', 'find-current'] : ['find-match'],
        )
      : words;
  }, [tokens, ranges, matches, current]);
  return (
    <>
      {marked.map((token, index) =>
        typeof token === 'string' ? (
          token
        ) : (
          <span key={index} className={token.classes.join(' ')}>
            <SyntaxTokens tokens={token.children} />
          </span>
        ),
      )}
    </>
  );
}
