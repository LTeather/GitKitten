import { useMemo } from 'react';
import { highlightSource } from '../syntax';
import { SourcePreview } from './SourcePreview';

export function MergeSource({ path, text }: { path: string; text: string | null }) {
  const tokens = useMemo(() => highlightSource(text ?? '', path), [text, path]);
  return text === null ? (
    <p className="merge-unavailable">Absent, binary or over the preview limit.</p>
  ) : (
    <SourcePreview key={path} text={text} tokens={tokens} />
  );
}
