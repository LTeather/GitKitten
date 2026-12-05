import { useMemo } from 'react';
import { highlightSource } from '../syntax';
import { SourcePreview } from './SourcePreview';
import type { MergeComparison, MergeLineMarks } from '../mergeDiff';
import { LineCounts } from './LineCounts';
import type { TextRange } from '../wordDiff';
import type { CodeScroll } from '../mergeNavigation';

export function MergeSource({
  path,
  text,
  lineMarks,
  comparison,
  wordMarks,
  scrollRequest,
  onSourceScroll,
}: {
  path: string;
  text: string | null;
  lineMarks?: MergeLineMarks;
  comparison?: MergeComparison | null;
  wordMarks?: Record<number, TextRange[]>;
  scrollRequest?: CodeScroll;
  onSourceScroll?: (line: number, left: number) => void;
}) {
  const tokens = useMemo(() => highlightSource(text ?? '', path), [text, path]);
  return text === null ? (
    <p className="merge-unavailable">Absent, binary or over the preview limit.</p>
  ) : (
    <>
      <div className="merge-source-meta">
        {comparison ? (
          <>
            <span>{comparison.coarse ? 'Changed ranges' : 'Compared with base'}</span>
            <LineCounts additions={comparison.additions} deletions={comparison.deletions} />
          </>
        ) : (
          <span>
            {lineMarks ? 'Original lines changed by either side' : 'Comparison unavailable'}
          </span>
        )}
      </div>
      <SourcePreview
        key={path}
        text={text}
        tokens={tokens}
        lineMarks={lineMarks}
        wordMarks={wordMarks}
        scrollRequest={scrollRequest}
        onSourceScroll={onSourceScroll}
      />
    </>
  );
}
