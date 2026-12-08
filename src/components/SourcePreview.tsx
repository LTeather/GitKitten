import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { splitSyntaxLines, type SyntaxToken } from '../syntax';
import { SyntaxTokens, type FoundRanges } from './SyntaxTokens';
import { useCodeDisplay, WRAP_LIMIT } from '../codeDisplay';
import { mergeLineLabels, mergeLineSymbols, type MergeLineMarks } from '../mergeDiff';
import type { TextRange } from '../wordDiff';
import type { CodeScroll } from '../mergeNavigation';

/** Merge panes line up with the editor beside them, so only diffs change size. */
const LINE_HEIGHT = 20;

/** Keep source line numbers cheap even when a large file falls back to plain text. */
export function SourcePreview({
  text,
  tokens,
  added = false,
  found,
  lineMarks,
  wordMarks,
  scrollRequest,
  onSourceScroll,
  onLineMenu,
}: {
  text: string;
  tokens: SyntaxToken[];
  /** A new file: every line is shown as added, as in a diff. */
  added?: boolean;
  /** Where searched text occurs in a line, counted from 0. */
  found?: (line: number) => FoundRanges | undefined;
  lineMarks?: MergeLineMarks;
  wordMarks?: Record<number, TextRange[]>;
  scrollRequest?: CodeScroll;
  onSourceScroll?: (line: number, left: number) => void;
  /** A right-clicked line, counted from 1. */
  onLineMenu?: (line: number, event: MouseEvent<HTMLElement>) => void;
}) {
  const display = useCodeDisplay();
  const rowHeight = added ? display.rowHeight : LINE_HEIGHT;
  const container = useRef<HTMLDivElement>(null);
  // The first row in view: scrolling within a row changes nothing to render.
  const [topRow, setTopRow] = useState(0);
  const [height, setHeight] = useState(300);
  const lines = useMemo(() => {
    const all = splitSyntaxLines(tokens);
    // Like a diff, do not count the empty line after a final newline.
    return added && text.endsWith('\n') ? all.slice(0, -1) : all;
  }, [tokens, added, text]);
  const columns = useMemo(
    () =>
      text
        .split('\n')
        .reduce((max, line) => Math.max(max, line.replaceAll('\t', '    ').length), 0),
    [text],
  );
  const wrapping = added && display.wrap && lines.length <= WRAP_LIMIT;
  const first = wrapping ? 0 : Math.max(0, topRow - 8);
  const count = wrapping ? lines.length : Math.ceil(height / rowHeight) + 16;
  useLayoutEffect(() => {
    if (!wrapping) setTopRow(Math.floor((container.current?.scrollTop ?? 0) / rowHeight));
  }, [wrapping, rowHeight]);
  useEffect(() => {
    if (scrollRequest)
      container.current?.scrollTo({
        top: scrollRequest.line * rowHeight,
        left: scrollRequest.left,
      });
  }, [scrollRequest?.line, scrollRequest?.left, scrollRequest?.revision]);

  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setHeight(node.clientHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className={`untracked-preview numbered-source${added ? ' added-source' : ''}${wrapping ? ' wrapped-source' : ''}`}
      ref={container}
      aria-label="Source code"
      tabIndex={onSourceScroll ? 0 : undefined}
      onScroll={(event) => {
        if (!wrapping) setTopRow(Math.floor(event.currentTarget.scrollTop / rowHeight));
        onSourceScroll?.(event.currentTarget.scrollTop / rowHeight, event.currentTarget.scrollLeft);
      }}
    >
      <div className="source-code">
        <div
          className="source-lines"
          style={
            wrapping
              ? undefined
              : {
                  height: lines.length * rowHeight,
                  // Wide enough for the line numbers at any text size.
                  minWidth: `calc(${columns}ch + ${added ? 52 + display.size * 4.2 : 78}px)`,
                }
          }
        >
          {lines.slice(first, first + count).map((line, offset) => (
            <div
              className={`source-line${lineMarks?.[first + offset] ? ` merge-line-${lineMarks[first + offset]}` : ''}`}
              data-line={first + offset + 1}
              data-row={first + offset}
              key={first + offset}
              style={wrapping ? undefined : { top: (first + offset) * rowHeight }}
              onContextMenu={onLineMenu && ((event) => onLineMenu(first + offset + 1, event))}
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
              {added && (
                <span className="diff-sign" aria-hidden="true">
                  +
                </span>
              )}
              <code className="syntax-code">
                <SyntaxTokens
                  tokens={line}
                  ranges={wordMarks?.[first + offset]}
                  found={found?.(first + offset)}
                />
              </code>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
