import { ChoicePicker } from './ChoicePicker';
import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { ContextMenu, useContextMenu } from './ContextMenu';
import { Columns2, History, Rows3, ScrollText, X } from 'lucide-react';
import { changeLines, parseDiff, splitDiff, type DiffLine, type LineExclusions } from '../diff';
import type { Diff, FileChange, FileSelection } from '../types';
import { LineCounts } from './LineCounts';
import { highlightDiff, highlightSource } from '../syntax';
import { SyntaxTokens } from './SyntaxTokens';
import { ImageComparison } from './ImageComparison';
import { fileStatus } from './FileStatusIcon';
import { SourcePreview } from './SourcePreview';
import { displayPath } from '../paths';

/** Hunk and line commit choices, offered for working changes that can be split. */
export interface HunkChoice {
  hunks: string[];
  state: (hunk: string) => 'all' | 'some' | 'none';
  /** `line` counts from the hunk's `@@` line (0). */
  isLineIncluded: (hunk: string, line: number) => boolean;
  onToggleHunk: (hunk: string) => void;
  /** Include or leave out lines, given per hunk text. */
  onSetLines: (lines: LineExclusions, include: boolean) => void;
  disabled: boolean;
}

interface Props {
  options?: { context: number; ignoreWhitespace: boolean };
  onOptions?: (options: { context: number; ignoreWhitespace: boolean }) => void;
  selection: FileSelection;
  diff: Diff | null;
  hunkChoice?: HunkChoice | null;
  /** Current line counts for the file, which change as working files are edited. */
  counts?: Pick<FileChange, 'additions' | 'deletions'>;
  onClose: () => void;
  /** Show the commits that changed this file, or who changed each line. */
  onHistory?: (path: string) => void;
  onBlame?: (path: string) => void;
  /** Throw away chosen working changes; `what` describes them for confirmation. */
  onDiscardLines?: (lines: LineExclusions, what: string) => void;
}

export function DiffViewer({
  options = { context: 3, ignoreWhitespace: false },
  onOptions,
  selection,
  diff,
  hunkChoice,
  counts = selection.file,
  onClose,
  onHistory,
  onBlame,
  onDiscardLines,
}: Props) {
  const [split, setSplit] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ top: 0, height: 800 });
  useEffect(() => {
    const node = content.current;
    if (!node) return;
    const observer = new ResizeObserver(() =>
      setViewport((current) => ({ ...current, height: node.clientHeight })),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    content.current?.scrollTo({ top: 0, left: 0 });
    setViewport((current) => ({ ...current, top: 0 }));
  }, [selection.file.path, selection.oid, split]);
  const lines = useMemo(
    () => (selection.source === 'untracked' ? [] : parseDiff(diff?.text || '')),
    [diff, selection.source],
  );
  // Git's file header (diff --git, index, ---/+++) is noise here, and so is the
  // @@ line of a single hunk: the line numbers already say where it is.
  const shown = useMemo(() => {
    const hunkCount = lines.filter(isHunkHeader).length;
    const keep = lines.filter(
      (line) =>
        line.kind !== 'header' ||
        line.text.startsWith('\\') ||
        (isHunkHeader(line) && hunkCount > 1),
    );
    // A mode-only change has nothing else to show, so keep its header then.
    return keep.length ? keep : lines;
  }, [lines]);
  const rows = useMemo(() => splitDiff(shown), [shown]);
  const rowCount = split ? rows.length : shown.length;
  const virtual = rowCount > 500;
  const firstRow = virtual ? Math.max(0, Math.floor(viewport.top / 20) - 10) : 0;
  const visibleRows = virtual ? Math.ceil(viewport.height / 20) + 20 : rowCount;
  // Rows stay in normal flow (a top padding stands in for the rows above) so the
  // diff widens to its longest line and row backgrounds follow horizontal scroll.
  // Every code cell is at least that wide, so virtual rows agree on one width.
  const longestLine = useMemo(
    () =>
      shown.reduce(
        (longest, line) => Math.max(longest, line.text.replace(/\t/g, '    ').length),
        0,
      ),
    [shown],
  );
  const positionRow = (index: number, node: React.ReactNode) =>
    virtual ? (
      <div className="virtual-diff-row" key={index} style={{ height: 20 }}>
        {node}
      </div>
    ) : (
      node
    );
  // Each line's hunk (-1 before the first) and position within it, counting the
  // hunk's @@ line as 0, as commit requests identify lines.
  const place = useMemo(() => {
    const map = new Map<DiffLine, { hunk: number; offset: number }>();
    let hunk = -1;
    let start = 0;
    lines.forEach((line, index) => {
      if (isHunkHeader(line)) {
        hunk++;
        start = index;
      }
      map.set(line, { hunk, offset: index - start });
    });
    return map;
  }, [lines]);
  const choice =
    !options.ignoreWhitespace &&
    options.context === 3 &&
    hunkChoice &&
    lines.filter(isHunkHeader).length === hunkChoice.hunks.length
      ? hunkChoice
      : null;
  const isChange = (line: DiffLine | null): line is DiffLine =>
    line?.kind === 'add' || line?.kind === 'remove';

  // Dragging down the gutter applies one choice to every line it passes; the
  // lines show the pending choice and it is saved once the pointer is released.
  const [drag, setDrag] = useState<{ include: boolean; lines: Set<DiffLine> } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const lineIncluded = (line: DiffLine) => {
    if (!choice) return true;
    if (drag?.lines.has(line)) return drag.include;
    const { hunk, offset } = place.get(line)!;
    return choice.isLineIncluded(choice.hunks[hunk], offset);
  };
  const choose = (chosen: Iterable<DiffLine>, include: boolean) => {
    if (!choice) return;
    const lines: LineExclusions = {};
    for (const line of chosen) {
      const { hunk, offset } = place.get(line)!;
      (lines[choice.hunks[hunk]] ??= []).push(offset);
    }
    choice.onSetLines(lines, include);
  };
  // The release handler is attached once per drag, so it reads the latest
  // choice and lines through refs rather than the render that started it.
  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  const dragging = !!drag;
  useEffect(() => {
    if (!dragging) return;
    const finish = () => {
      const current = dragRef.current;
      setDrag(null);
      if (current) chooseRef.current(current.lines, current.include);
    };
    window.addEventListener('pointerup', finish, { once: true });
    window.addEventListener('pointercancel', finish, { once: true });
    return () => {
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
  }, [dragging]);
  const startDrag = (line: DiffLine, event: PointerEvent<HTMLElement>) => {
    if (!choice || choice.disabled || event.button !== 0) return;
    event.preventDefault();
    // Let pointerenter reach the other lines while dragging.
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setDrag({ include: !lineIncluded(line), lines: new Set([line]) });
  };
  const extendDrag = (line: DiffLine) => {
    if (!drag || drag.lines.has(line)) return;
    setDrag({ ...drag, lines: new Set(drag.lines).add(line) });
  };

  /** The gutter checkbox of a changed line; other lines get a matching blank. */
  const lineToggle = (line: DiffLine | null) => {
    if (!choice) return null;
    if (!isChange(line)) return <span className="line-toggle blank" aria-hidden="true" />;
    const included = lineIncluded(line);
    const number = line.kind === 'add' ? line.newLine : line.oldLine;
    // A real checkbox, so it matches the hunk checkboxes exactly. Pointer input
    // goes through the drag handlers, so the native toggle on click is cancelled.
    return (
      <input
        type="checkbox"
        className="line-toggle"
        checked={included}
        readOnly
        disabled={choice.disabled}
        aria-label={`Include ${line.kind === 'add' ? 'added' : 'removed'} line ${number} in commit`}
        onPointerDown={(event) => startDrag(line, event)}
        onPointerEnter={() => extendDrag(line)}
        onClick={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (event.key !== ' ' && event.key !== 'Enter') return;
          event.preventDefault();
          choose([line], !included);
        }}
      />
    );
  };
  /** Dim lines that will stay out of the commit, including context of left-out hunks. */
  const excludedLine = (line: DiffLine | null) => {
    if (!choice || !line) return false;
    if (isChange(line)) return !lineIncluded(line);
    const hunk = choice.hunks[place.get(line)?.hunk ?? -1];
    return hunk !== undefined && choice.state(hunk) === 'none';
  };
  const hunkHeader = (line: DiffLine, key: number) => {
    const index = place.get(line)?.hunk ?? -1;
    const hunk = choice?.hunks[index];
    if (!choice || hunk === undefined || !line.text.startsWith('@@ ')) return null;
    const state = choice.state(hunk);
    return (
      <label
        className={`diff-line header hunk-header ${state === 'none' ? 'excluded' : ''}`}
        key={key}
      >
        <input
          type="checkbox"
          aria-label={`Include change ${index + 1} of ${choice.hunks.length} in commit`}
          checked={state === 'all'}
          ref={(element) => {
            if (element) element.indeterminate = state === 'some';
          }}
          disabled={choice.disabled}
          onChange={() => choice.onToggleHunk(hunk)}
        />
        <code className="syntax-code">{line.text}</code>
      </label>
    );
  };
  const lineSummary = (() => {
    if (!choice) return null;
    let total = 0;
    let included = 0;
    choice.hunks.forEach((hunk) =>
      changeLines(hunk).forEach((offset) => {
        total++;
        if (choice.isLineIncluded(hunk, offset)) included++;
      }),
    );
    return `${included} of ${total} changed lines selected`;
  })();
  const sourceTokens = useMemo(
    () =>
      selection.source === 'untracked' && diff && !diff.binary
        ? highlightSource(diff.text, selection.file.path)
        : [],
    [selection, diff],
  );
  const highlighted = useMemo(
    () => highlightDiff(lines, selection.file.path),
    [lines, selection.file.path],
  );
  const tokensByLine = useMemo(
    () => new Map(lines.map((line, index) => [line, highlighted[index]])),
    [lines, highlighted],
  );
  // Right-clicking a changed line offers to discard it or its whole change.
  const menus = useContextMenu();
  const discardMenu = (line: DiffLine | null, event: MouseEvent<HTMLElement>) => {
    if (!choice || !onDiscardLines || !isChange(line)) return;
    const { hunk, offset } = place.get(line)!;
    const text = choice.hunks[hunk];
    const number = line.kind === 'add' ? line.newLine : line.oldLine;
    menus.open(event, `Discard options for line ${number}`, [
      {
        label: `Discard ${line.kind === 'add' ? 'added' : 'removed'} line ${number}…`,
        danger: true,
        disabled: choice.disabled && 'Wait for the current action to finish.',
        onSelect: () => onDiscardLines({ [text]: [offset] }, `line ${number}`),
      },
      {
        label: `Discard change ${hunk + 1}…`,
        danger: true,
        disabled: choice.disabled && 'Wait for the current action to finish.',
        onSelect: () => onDiscardLines({ [text]: changeLines(text) }, `change ${hunk + 1}`),
      },
    ]);
  };
  const sign = (line: DiffLine) => (line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ' ');
  const cell = (line: DiffLine | null, side: 'old' | 'new') => (
    <div
      className={`diff-cell ${line?.kind || 'blank'} ${excludedLine(line) ? 'excluded' : ''}`}
      onContextMenu={(event) => discardMenu(line, event)}
    >
      {lineToggle(line)}
      <span className="line-number">{side === 'old' ? line?.oldLine : line?.newLine}</span>
      <span className="diff-sign" aria-hidden="true">
        {line && sign(line)}
      </span>
      <code className="syntax-code">
        {line && (
          <SyntaxTokens
            tokens={tokensByLine.get(line)?.[side === 'old' ? 'old' : 'next'] || [line.text]}
          />
        )}
      </code>
    </div>
  );

  return (
    <section className="diff-viewer" aria-label="File diff">
      <div className="diff-heading">
        <div>
          <strong>{displayPath(selection.file.path)}</strong>
          <span className="diff-subtitle">
            {selection.source === 'commit'
              ? 'Committed changes'
              : selection.source === 'compare'
                ? 'Compared changes'
                : fileStatus(selection.file).kind === 'added'
                  ? 'New'
                  : `${selection.source} changes`}
            <LineCounts additions={counts.additions} deletions={counts.deletions} />
          </span>
        </div>
        {lineSummary && <span className="hunk-summary">{lineSummary}</span>}
        {onOptions && !diff?.image && !diff?.binary && selection.source !== 'untracked' && (
          <div className="diff-options">
            <label>
              <input
                type="checkbox"
                checked={options.ignoreWhitespace}
                onChange={(event) =>
                  onOptions({ ...options, ignoreWhitespace: event.target.checked })
                }
              />
              Hide whitespace
            </label>
            <label>
              Context
              <ChoicePicker
                label="Diff context"
                className="compact-choice"
                value={String(options.context)}
                choices={[
                  { value: '3', label: '3 lines' },
                  { value: '20', label: '20 lines' },
                  { value: '100000', label: 'Whole file' },
                ]}
                onChange={(value) => onOptions({ ...options, context: Number(value) })}
              />
            </label>
          </div>
        )}
        {!diff?.image && (
          <button
            data-tooltip={split ? 'Unified diff' : 'Split diff'}
            aria-label={split ? 'Unified diff' : 'Split diff'}
            onClick={() => setSplit(!split)}
          >
            {split ? <Rows3 size={16} /> : <Columns2 size={16} />}
          </button>
        )}
        {onHistory && selection.source !== 'untracked' && (
          <button
            data-tooltip="File history"
            aria-label="File history"
            onClick={() => onHistory(selection.file.path)}
          >
            <History size={16} />
          </button>
        )}
        {onBlame && selection.source === 'working' && selection.file.worktree !== 'D' && (
          <button
            data-tooltip="Blame: who changed each line"
            aria-label="Blame"
            onClick={() => onBlame(selection.file.path)}
          >
            <ScrollText size={16} />
          </button>
        )}
        <button aria-label="Close diff" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      {diff?.truncated && (
        <div className="notice">Preview truncated. Use your editor for the complete file.</div>
      )}
      {(options.ignoreWhitespace || options.context !== 3) && selection.source === 'working' && (
        <div className="notice">
          Return to 3 lines of context with whitespace visible to select or discard individual
          changes.
        </div>
      )}
      <div
        className="diff-content"
        ref={content}
        onScroll={(event) => {
          const top = event.currentTarget.scrollTop;
          setViewport((current) => ({ ...current, top }));
        }}
      >
        {!diff ? (
          <div className="empty-state loading-message">Loading diff…</div>
        ) : diff.image ? (
          <ImageComparison
            path={selection.file.path}
            before={diff.image.before}
            after={diff.image.after}
          />
        ) : diff.binary ? (
          <div className="empty-state">{diff.text}</div>
        ) : !diff.text ? (
          <div className="empty-state">No text changes to display.</div>
        ) : selection.source === 'untracked' ? (
          <SourcePreview key={selection.file.path} text={diff.text} tokens={sourceTokens} added />
        ) : (
          <div
            className={`diff-code${split ? ' split-diff' : ''}`}
            style={
              {
                '--diff-chars': longestLine,
                ...(virtual ? { height: rowCount * 20, paddingTop: firstRow * 20 } : {}),
              } as React.CSSProperties
            }
          >
            {split
              ? rows.slice(firstRow, firstRow + visibleRows).map((row, offset) =>
                  positionRow(
                    firstRow + offset,
                    (row.left &&
                      row.left === row.right &&
                      hunkHeader(row.left, firstRow + offset)) || (
                      <div className="split-row" key={firstRow + offset}>
                        {cell(row.left, 'old')}
                        {cell(row.right, 'new')}
                      </div>
                    ),
                  ),
                )
              : shown.slice(firstRow, firstRow + visibleRows).map((line, offset) =>
                  positionRow(
                    firstRow + offset,
                    hunkHeader(line, firstRow + offset) || (
                      <div
                        className={`diff-line ${line.kind} ${excludedLine(line) ? 'excluded' : ''}`}
                        key={firstRow + offset}
                        onContextMenu={(event) => discardMenu(line, event)}
                      >
                        {lineToggle(line)}
                        <span className="line-number">{line.oldLine}</span>
                        <span className="line-number">{line.newLine}</span>
                        <span className="diff-sign" aria-hidden="true">
                          {sign(line)}
                        </span>
                        <code className="syntax-code">
                          <SyntaxTokens
                            tokens={
                              tokensByLine.get(line)?.[line.kind === 'remove' ? 'old' : 'next'] || [
                                line.text,
                              ]
                            }
                          />
                        </code>
                      </div>
                    ),
                  ),
                )}
          </div>
        )}
      </div>
      <ContextMenu menu={menus.menu} onClose={menus.close} />
    </section>
  );
}

const isHunkHeader = (line: DiffLine) => line.kind === 'header' && line.text.startsWith('@@ ');
