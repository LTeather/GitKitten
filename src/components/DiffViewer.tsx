import { ChoicePicker } from './ChoicePicker';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { ContextMenu, useContextMenu, type MenuItem } from './ContextMenu';
import {
  ChevronDown,
  ChevronUp,
  Columns2,
  History,
  Rows3,
  ScrollText,
  Search,
  X,
} from 'lucide-react';
import {
  changeLines,
  lineInNewFile,
  parseDiff,
  splitDiff,
  type DiffLine,
  type LineExclusions,
} from '../diff';
import type { Diff, FileChange, FileSelection } from '../types';
import { LineCounts } from './LineCounts';
import { highlightDiff, highlightSource } from '../syntax';
import { SyntaxTokens, type FoundRanges } from './SyntaxTokens';
import { ImageComparison } from './ImageComparison';
import { fileStatus } from './FileStatusIcon';
import { SourcePreview } from './SourcePreview';
import { displayPath } from '../paths';
import { useCodeDisplay, WRAP_LIMIT } from '../codeDisplay';
import { changeBlocks, FIND_LIMIT, findText, step } from '../diffFind';
import { isTyping, matchesShortcut, shortcutsBlocked } from '../shortcuts';
import { useMenuActions } from '../appMenu';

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
  /** Open the working file in the user's editor. */
  editor?: { name: string; disabled?: string | false; open: (line: number) => void };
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
  editor,
}: Props) {
  const { size, rowHeight, wrap, split: savedSplit, onSplit } = useCodeDisplay();
  // The new layout shows at once; a failed save goes back to the saved one.
  const [pendingSplit, setPendingSplit] = useState<boolean | null>(null);
  const split = pendingSplit ?? savedSplit;
  const setSplit = (next: boolean) => {
    setPendingSplit(next);
    if (onSplit)
      void onSplit(next)
        .catch(() => undefined)
        .finally(() => setPendingSplit(null));
  };
  const viewer = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // The first row in view: scrolling within a row changes nothing to render.
  const [topRow, setTopRow] = useState(0);
  const [height, setHeight] = useState(800);
  useEffect(() => {
    const node = content.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setHeight(node.clientHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    content.current?.scrollTo({ top: 0, left: 0 });
    setTopRow(0);
  }, [selection.file.path, selection.oid, split]);
  const lines = useMemo(
    () => (selection.source === 'untracked' ? [] : parseDiff(diff?.text || '')),
    [diff, selection.source],
  );
  const hunkCount = useMemo(() => lines.filter(isHunkHeader).length, [lines]);
  // Git's file header (diff --git, index, ---/+++) is noise here, and so is the
  // @@ line of a single hunk: the line numbers already say where it is.
  const shown = useMemo(() => {
    const keep = lines.filter(
      (line) =>
        line.kind !== 'header' ||
        line.text.startsWith('\\') ||
        (isHunkHeader(line) && hunkCount > 1),
    );
    // A mode-only change has nothing else to show, so keep its header then.
    return keep.length ? keep : lines;
  }, [lines, hunkCount]);
  const rows = useMemo(() => (split ? splitDiff(shown) : []), [split, shown]);
  const rowCount = split ? rows.length : shown.length;
  const wrapping = wrap && rowCount <= WRAP_LIMIT;
  const virtual = !wrapping && rowCount > 500;
  const firstRow = virtual ? Math.max(0, topRow - 10) : 0;
  const visibleRows = virtual ? Math.ceil(height / rowHeight) + 20 : rowCount;
  // Where the view is only matters once rows are left out, and in their current size.
  useLayoutEffect(() => {
    if (virtual) setTopRow(Math.floor((content.current?.scrollTop ?? 0) / rowHeight));
  }, [virtual, rowHeight]);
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
      <div className="virtual-diff-row" key={index} style={{ height: rowHeight }}>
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
    hunkCount === hunkChoice.hunks.length
      ? hunkChoice
      : null;

  const hunkStates = useMemo(() => choice?.hunks.map((hunk) => choice.state(hunk)), [choice]);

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
    return hunkStates?.[place.get(line)?.hunk ?? -1] === 'none';
  };
  const hunkHeader = (line: DiffLine, key: number) => {
    const index = place.get(line)?.hunk ?? -1;
    const hunk = choice?.hunks[index];
    if (!choice || hunk === undefined || !line.text.startsWith('@@ ')) return null;
    const state = hunkStates?.[index];
    return (
      <label
        className={`diff-line header hunk-header ${state === 'none' ? 'excluded' : ''}`}
        key={key}
        data-row={key}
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
  const lineSummary = useMemo(() => {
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
  }, [choice]);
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
  // Right-clicking a line offers to open it in the editor, and a changed one to
  // discard it or its whole change.
  const menus = useContextMenu();
  const editorItem = (line: number): MenuItem[] =>
    editor
      ? [
          {
            label: `Open line ${line} in ${editor.name}`,
            disabled: editor.disabled,
            onSelect: () => editor.open(line),
          },
        ]
      : [];
  const lineMenu = (line: DiffLine | null, event: MouseEvent<HTMLElement>) => {
    if (!line) return;
    const target = lineInNewFile(lines, line);
    const items = target === null ? [] : editorItem(target);
    const number = line.kind === 'remove' ? line.oldLine : line.newLine;
    if (choice && onDiscardLines && isChange(line)) {
      const { hunk, offset } = place.get(line)!;
      const text = choice.hunks[hunk];
      if (items.length) items.push('separator');
      items.push(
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
      );
    }
    if (items.length) menus.open(event, `Actions for line ${number}`, items);
  };

  // Finding text searches the whole diff, including rows that are not rendered.
  const findInput = useRef<HTMLInputElement>(null);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState('');
  const [match, setMatch] = useState<number | null>(null);
  const [block, setBlock] = useState<number | null>(null);
  // The query stays for the next file; where the user was in this one does not.
  useEffect(() => {
    setMatch(null);
    setBlock(null);
  }, [selection.file.path, selection.source, selection.oid, split]);
  const untracked = selection.source === 'untracked';
  const findable = !diff?.image && !diff?.binary;
  const searched = useMemo(() => {
    if (!finding || !findable) return [];
    if (untracked) return (diff?.text ?? '').split('\n');
    return shown.map((line) => (line.kind === 'header' ? '' : line.text.slice(1)));
  }, [finding, findable, untracked, diff, shown]);
  const matches = useMemo(() => findText(searched, query), [searched, query]);
  const rangesByLine = useMemo(() => {
    const ranges = new Map<number, FoundRanges['ranges']>();
    for (const { line, range } of matches) {
      const list = ranges.get(line);
      if (list) list.push(range);
      else ranges.set(line, [range]);
    }
    return ranges;
  }, [matches]);
  const currentMatch = match === null ? undefined : matches[match];
  const foundIn = (line: number): FoundRanges | undefined => {
    const ranges = rangesByLine.get(line);
    return (
      ranges && {
        ranges,
        current: currentMatch?.line === line ? currentMatch.range : undefined,
      }
    );
  };
  const lineIndex = useMemo(
    () => new Map(shown.map((line, index) => [line, index] as const)),
    [shown],
  );
  const foundOn = (line: DiffLine) => foundIn(lineIndex.get(line) ?? -1);

  const blocks = useMemo(
    () =>
      changeBlocks(
        split
          ? rows.map((row) => isChange(row.left) || isChange(row.right))
          : shown.map((line) => isChange(line)),
      ),
    [split, rows, shown],
  );
  const currentBlock = block === null ? undefined : blocks[block];
  const inBlock = (row: number) =>
    currentBlock && row >= currentBlock[0] && row < currentBlock[1] ? ' current-change' : '';

  /** Scroll a row into view, with some lines around it. */
  function showRow(row: number, end = row + 1) {
    // A new file scrolls in its own container.
    const scroller =
      content.current?.querySelector<HTMLElement>('.numbered-source') ?? content.current;
    if (!scroller) return;
    const at = (index: number) => {
      const node = scroller.querySelector(`[data-row="${index}"]`);
      // Rows outside the window are not there to measure, but all have one height.
      if (!node) return index * rowHeight;
      return (
        node.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
      );
    };
    const top = at(row);
    const bottom = at(end - 1) + rowHeight;
    const height = scroller.clientHeight;
    if (top < scroller.scrollTop + rowHeight || bottom > scroller.scrollTop + height - rowHeight)
      scroller.scrollTo({ top: Math.max(0, top - height / 3) });
  }
  // Runs after the current match is marked; once its row is rendered, the match
  // itself may still be off to the side.
  useLayoutEffect(() => {
    if (!currentMatch) return;
    const line = shown[currentMatch.line];
    showRow(
      split && !untracked
        ? rows.findIndex((row) => row.left === line || row.right === line)
        : currentMatch.line,
    );
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        content.current
          ?.querySelector('.find-current')
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
      );
    });
    return () => cancelAnimationFrame(frame);
    // A refresh of the same file must not scroll back to the match.
  }, [match, query]);
  const stepMatch = (by: 1 | -1) => {
    if (matches.length) setMatch(step(match, by, matches.length));
  };
  function stepBlock(by: 1 | -1) {
    if (!blocks.length) return;
    const next = step(block, by, blocks.length);
    setBlock(next);
    showRow(...blocks[next]);
  }
  function openFind() {
    // Start from the selected text, like editors do.
    const selected = getSelection();
    const text = selected?.toString() ?? '';
    if (text && !/\n/.test(text) && content.current?.contains(selected!.anchorNode)) {
      setQuery(text);
      setMatch(null);
    }
    setFinding(true);
    // Focusing waits for the field to appear, or selects its text if it is there.
    requestAnimationFrame(() => findInput.current?.select());
  }
  function closeFind() {
    setFinding(false);
    setMatch(null);
    content.current?.focus({ preventScroll: true });
  }
  useMenuActions({ find: findable && openFind });
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      // A stash shows its diff in a dialog, where only that diff answers.
      const dialog = viewer.current?.closest('dialog');
      if (
        dialog
          ? document.querySelector('.context-menu') ||
            [...document.querySelectorAll('dialog[open]')].at(-1) !== dialog
          : shortcutsBlocked()
      )
        return;
      const typing = isTyping(event) && event.target !== findInput.current;
      if (findable && matchesShortcut(event, 'find')) openFind();
      else if (!typing && matchesShortcut(event, 'nextChange')) stepBlock(1);
      else if (!typing && matchesShortcut(event, 'previousChange')) stepBlock(-1);
      else return;
      event.preventDefault();
    };
    // Before the app's own handler, for which Find means the history.
    window.addEventListener('keydown', keydown, true);
    return () => window.removeEventListener('keydown', keydown, true);
  });

  const sign = (line: DiffLine) => (line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ' ');
  const cell = (line: DiffLine | null, side: 'old' | 'new') => (
    <div
      className={`diff-cell ${line?.kind || 'blank'} ${excludedLine(line) ? 'excluded' : ''}`}
      onContextMenu={(event) => lineMenu(line, event)}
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
            found={foundOn(line)}
          />
        )}
      </code>
    </div>
  );

  return (
    <section
      className={`diff-viewer${wrapping ? ' wrap-lines' : ''}`}
      aria-label="File diff"
      ref={viewer}
      style={{ '--code-size': `${size}px`, '--code-line': `${rowHeight}px` } as React.CSSProperties}
    >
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
        {findable && (
          <button data-tooltip="Find in diff" aria-label="Find in diff" onClick={openFind}>
            <Search size={16} />
          </button>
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
      {finding && findable && (
        <div className="diff-find" role="search">
          <div className="search-field">
            <Search size={13} aria-hidden="true" />
            <input
              ref={findInput}
              autoFocus
              value={query}
              aria-label="Find in this diff"
              placeholder="Find in this diff"
              spellCheck={false}
              onChange={(event) => {
                setQuery(event.target.value);
                setMatch(event.target.value ? 0 : null);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
                  event.preventDefault();
                  stepMatch(event.shiftKey ? -1 : 1);
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  closeFind();
                }
              }}
            />
          </div>
          <span className="find-status" role="status">
            {query &&
              (matches.length
                ? `${currentMatch ? `${match! + 1} of ` : ''}${matches.length}${matches.length === FIND_LIMIT ? '+' : ''}${currentMatch ? '' : ' found'}`
                : diff && 'No matches')}
          </span>
          <button
            aria-label="Previous match"
            data-tooltip="Previous match"
            disabled={!matches.length}
            onClick={() => stepMatch(-1)}
          >
            <ChevronUp size={15} />
          </button>
          <button
            aria-label="Next match"
            data-tooltip="Next match"
            disabled={!matches.length}
            onClick={() => stepMatch(1)}
          >
            <ChevronDown size={15} />
          </button>
          <button aria-label="Close find" onClick={closeFind}>
            <X size={15} />
          </button>
        </div>
      )}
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
        tabIndex={-1}
        onScroll={(event) => {
          if (virtual) setTopRow(Math.floor(event.currentTarget.scrollTop / rowHeight));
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
          <SourcePreview
            key={selection.file.path}
            text={diff.text}
            tokens={sourceTokens}
            found={foundIn}
            added
            onLineMenu={
              editor &&
              ((line, event) => menus.open(event, `Actions for line ${line}`, editorItem(line)))
            }
          />
        ) : (
          <div
            className={`diff-code${split ? ' split-diff' : ''}`}
            style={
              {
                '--diff-chars': longestLine,
                ...(virtual
                  ? { height: rowCount * rowHeight, paddingTop: firstRow * rowHeight }
                  : {}),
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
                      <div
                        className={`split-row${inBlock(firstRow + offset)}`}
                        key={firstRow + offset}
                        data-row={firstRow + offset}
                      >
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
                        className={`diff-line ${line.kind} ${excludedLine(line) ? 'excluded' : ''}${inBlock(firstRow + offset)}`}
                        key={firstRow + offset}
                        data-row={firstRow + offset}
                        onContextMenu={(event) => lineMenu(line, event)}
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
                            found={foundOn(line)}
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
const isChange = (line: DiffLine | null): line is DiffLine =>
  line?.kind === 'add' || line?.kind === 'remove';
