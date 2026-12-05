import { useEffect, useMemo, useRef, useState } from 'react';
import { splitSyntaxLines, type SyntaxToken } from '../syntax';
import { SyntaxTokens } from './SyntaxTokens';
import { mergeLineLabels, mergeLineSymbols, type MergeLineMarks } from '../mergeDiff';
import type { TextRange } from '../wordDiff';
import type { CodeScroll } from '../mergeNavigation';

const LINE_HEIGHT = 20;

/** Keep source line numbers cheap even when a large file falls back to plain text. */
export function SourcePreview({
  text,
  tokens,
  lineMarks,
  wordMarks,
  scrollRequest,
  onSourceScroll,
}: {
  text: string;
  tokens: SyntaxToken[];
  lineMarks?: MergeLineMarks;
  wordMarks?: Record<number, TextRange[]>;
  scrollRequest?: CodeScroll;
  onSourceScroll?: (line: number, left: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ top: 0, height: 300 });
  const lines = useMemo(() => splitSyntaxLines(tokens), [tokens]);
  const columns = useMemo(
    () =>
      text
        .split('\n')
        .reduce((max, line) => Math.max(max, line.replaceAll('\t', '    ').length), 0),
    [text],
  );
  const first = Math.max(0, Math.floor(viewport.top / LINE_HEIGHT) - 8);
  const count = Math.ceil(viewport.height / LINE_HEIGHT) + 16;
  useEffect(() => {
    if (scrollRequest)
      container.current?.scrollTo({
        top: scrollRequest.line * LINE_HEIGHT,
        left: scrollRequest.left,
      });
  }, [scrollRequest?.line, scrollRequest?.left, scrollRequest?.revision]);

  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const observer = new ResizeObserver(() =>
      setViewport((current) => ({ ...current, height: node.clientHeight })),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className="untracked-preview numbered-source"
      ref={container}
      aria-label="Source code"
      tabIndex={onSourceScroll ? 0 : undefined}
      onScroll={(event) => {
        const top = event.currentTarget.scrollTop;
        setViewport((current) => ({ ...current, top }));
        onSourceScroll?.(
          event.currentTarget.scrollTop / LINE_HEIGHT,
          event.currentTarget.scrollLeft,
        );
      }}
    >
      <div className="source-code">
        <div
          className="source-lines"
          style={{ height: lines.length * LINE_HEIGHT, minWidth: `calc(${columns}ch + 78px)` }}
        >
          {lines.slice(first, first + count).map((line, offset) => (
            <div
              className={`source-line${lineMarks?.[first + offset] ? ` merge-line-${lineMarks[first + offset]}` : ''}`}
              data-line={first + offset + 1}
              key={first + offset}
              style={{ top: (first + offset) * LINE_HEIGHT }}
            >
              <span
                className="line-number"
                aria-hidden={lineMarks?.[first + offset] ? undefined : true}
                data-marker={
                  lineMarks?.[first + offset]
                    ? mergeLineSymbols[lineMarks[first + offset]]
                    : undefined
                }
                aria-label={
                  lineMarks?.[first + offset]
                    ? `Line ${first + offset + 1}: ${mergeLineLabels[lineMarks[first + offset]]}`
                    : undefined
                }
                data-tooltip={
                  lineMarks?.[first + offset]
                    ? mergeLineLabels[lineMarks[first + offset]]
                    : undefined
                }
              >
                {first + offset + 1}
              </span>
              <code className="syntax-code">
                <SyntaxTokens tokens={line} ranges={wordMarks?.[first + offset]} />
              </code>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
