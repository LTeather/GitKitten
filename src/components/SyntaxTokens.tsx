import type { SyntaxToken } from '../syntax';

export function SyntaxTokens({ tokens }: { tokens: SyntaxToken[] }) {
  return (
    <>
      {tokens.map((token, index) =>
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
