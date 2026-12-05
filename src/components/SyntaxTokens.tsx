import { useMemo } from 'react';
import { markSyntaxRanges, type SyntaxToken } from '../syntax';
import type { TextRange } from '../wordDiff';

export function SyntaxTokens({ tokens, ranges }: { tokens: SyntaxToken[]; ranges?: TextRange[] }) {
  const marked = useMemo(
    () => (ranges ? markSyntaxRanges(tokens, ranges) : tokens),
    [tokens, ranges],
  );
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
