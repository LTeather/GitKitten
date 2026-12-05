import { useEffect, useMemo, useRef, useState } from 'react';
import { highlightSource, splitSyntaxLines } from '../syntax';
import { SyntaxTokens } from './SyntaxTokens';
import { mergeLineSymbols, type MergeLineMarks } from '../mergeDiff';
import type { TextRange } from '../wordDiff';
import type { CodeScroll } from '../mergeNavigation';

const LINE_HEIGHT = 20;
const PADDING = 12;

/** Native text editing with a text-only syntax layer and virtualized line numbers. */
export function CodeEditor({
  path,
  value,
  label,
  disabled,
  onChange,
  id,
  lineMarks,
  wordMarks,
  scrollRequest,
  onSourceScroll,
  pane,
}: {
  path: string;
  value: string;
  label: string;
  disabled: boolean;
  onChange: (value: string) => void;
  id?: string;
  lineMarks?: MergeLineMarks;
  wordMarks?: Record<number, TextRange[]>;
  scrollRequest?: CodeScroll;
  onSourceScroll?: (line: number, left: number) => void;
  pane?: string;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [viewport, setViewport] = useState({ top: 0, left: 0, height: 260 });
  const lines = useMemo(() => splitSyntaxLines(highlightSource(value, path)), [value, path]);
  const first = Math.max(0, Math.floor(viewport.top / LINE_HEIGHT) - 4);
  const visible = lines.slice(first, first + Math.ceil(viewport.height / LINE_HEIGHT) + 8);
  useEffect(() => {
    if (scrollRequest)
      input.current?.scrollTo({ top: scrollRequest.line * LINE_HEIGHT, left: scrollRequest.left });
  }, [scrollRequest?.line, scrollRequest?.left, scrollRequest?.revision]);
  const sync = (node: HTMLTextAreaElement) =>
    setViewport({ top: node.scrollTop, left: node.scrollLeft, height: node.clientHeight });
  useEffect(() => {
    const node = input.current;
    if (!node) return;
    const observer = new ResizeObserver(() => sync(node));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (input.current) sync(input.current);
  }, [value]);
  return (
    <div className={`code-editor${disabled ? ' disabled' : ''}`} data-merge-pane={pane}>
      <div className="code-editor-gutter" aria-hidden="true">
        {visible.map((_, offset) => (
          <span
            className={
              lineMarks?.[first + offset] ? `merge-line-${lineMarks[first + offset]}` : undefined
            }
            data-marker={
              lineMarks?.[first + offset] ? mergeLineSymbols[lineMarks[first + offset]] : undefined
            }
            key={first + offset}
            style={{ top: PADDING + (first + offset) * LINE_HEIGHT - viewport.top }}
          >
            {first + offset + 1}
          </span>
        ))}
      </div>
      <div className="code-editor-main">
        <div className="code-editor-line-backgrounds" aria-hidden="true">
          {visible.map((_, offset) =>
            lineMarks?.[first + offset] ? (
              <div
                key={first + offset}
                className={`merge-line-fill merge-line-${lineMarks[first + offset]}`}
                style={{ top: PADDING + (first + offset) * LINE_HEIGHT - viewport.top }}
              />
            ) : null,
          )}
        </div>
        <div className="code-editor-highlight" aria-hidden="true">
          {visible.map((tokens, offset) => (
            <code
              className="syntax-code"
              key={first + offset}
              style={{
                top: PADDING + (first + offset) * LINE_HEIGHT - viewport.top,
                left: PADDING - viewport.left,
              }}
            >
              <SyntaxTokens tokens={tokens} ranges={wordMarks?.[first + offset]} />
            </code>
          ))}
        </div>
        <textarea
          id={id}
          ref={input}
          aria-label={label}
          value={value}
          disabled={disabled}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          onScroll={(event) => {
            sync(event.currentTarget);
            onSourceScroll?.(
              event.currentTarget.scrollTop / LINE_HEIGHT,
              event.currentTarget.scrollLeft,
            );
          }}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </div>
  );
}
