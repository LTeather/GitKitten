import { useMemo, useState } from 'react';
import { Columns2, Rows3, X } from 'lucide-react';
import { parseDiff, splitDiff, type DiffLine } from '../diff';
import type { Diff, FileChange, FileSelection } from '../types';
import { LineCounts } from './LineCounts';
import { highlightDiff, highlightSource } from '../syntax';
import { SyntaxTokens } from './SyntaxTokens';
import { ImageComparison } from './ImageComparison';
import { SourcePreview } from './SourcePreview';

/** Per-hunk commit choice, offered for working changes that can be split. */
export interface HunkChoice {
  hunks: string[];
  isIncluded: (hunk: string) => boolean;
  onToggle: (hunk: string) => void;
  disabled: boolean;
}

interface Props {
  selection: FileSelection;
  diff: Diff | null;
  hunkChoice?: HunkChoice | null;
  /** Current line counts for the file, which change as working files are edited. */
  counts?: Pick<FileChange, 'additions' | 'deletions'>;
  onClose: () => void;
}

export function DiffViewer({
  selection,
  diff,
  hunkChoice,
  counts = selection.file,
  onClose,
}: Props) {
  const [split, setSplit] = useState(false);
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
  // Which hunk each line belongs to (-1 before the first), in diff order.
  const hunkOf = useMemo(() => {
    const map = new Map<DiffLine, number>();
    let index = -1;
    for (const line of lines) {
      if (isHunkHeader(line)) index++;
      map.set(line, index);
    }
    return map;
  }, [lines]);
  const choice =
    hunkChoice && lines.filter(isHunkHeader).length === hunkChoice.hunks.length ? hunkChoice : null;
  const excludedLine = (line: DiffLine | null) => {
    if (!choice || !line) return false;
    const hunk = choice.hunks[hunkOf.get(line) ?? -1];
    return hunk !== undefined && !choice.isIncluded(hunk);
  };
  const hunkHeader = (line: DiffLine, key: number) => {
    const index = hunkOf.get(line) ?? -1;
    const hunk = choice?.hunks[index];
    if (!choice || hunk === undefined || !line.text.startsWith('@@ ')) return null;
    return (
      <label
        className={`diff-line header hunk-header ${choice.isIncluded(hunk) ? '' : 'excluded'}`}
        key={key}
      >
        <input
          type="checkbox"
          aria-label={`Include change ${index + 1} of ${choice.hunks.length} in commit`}
          checked={choice.isIncluded(hunk)}
          disabled={choice.disabled}
          onChange={() => choice.onToggle(hunk)}
        />
        <code className="syntax-code">{line.text}</code>
      </label>
    );
  };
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
  const sign = (line: DiffLine) => (line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ' ');
  const cell = (line: DiffLine | null, side: 'old' | 'new') => (
    <div className={`diff-cell ${line?.kind || 'blank'}`}>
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
          <strong>{selection.file.path}</strong>
          <span className="diff-subtitle">
            {selection.source === 'commit' ? 'Committed changes' : `${selection.source} changes`}
            <LineCounts additions={counts.additions} deletions={counts.deletions} />
          </span>
        </div>
        {choice && (
          <span className="hunk-summary">
            {choice.hunks.filter(choice.isIncluded).length} of {choice.hunks.length} changes
            selected
          </span>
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
        <button aria-label="Close diff" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      {diff?.truncated && (
        <div className="notice">Preview truncated. Use your editor for the complete file.</div>
      )}
      <div className="diff-content">
        {!diff ? (
          <div className="empty-state">Loading diff…</div>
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
          <SourcePreview key={selection.file.path} text={diff.text} tokens={sourceTokens} />
        ) : (
          <div className="diff-code">
            {split
              ? rows.map(
                  (row, i) =>
                    (row.left && row.left === row.right && hunkHeader(row.left, i)) || (
                      <div
                        className={`split-row ${excludedLine(row.left ?? row.right) ? 'excluded' : ''}`}
                        key={i}
                      >
                        {cell(row.left, 'old')}
                        {cell(row.right, 'new')}
                      </div>
                    ),
                )
              : shown.map(
                  (line, i) =>
                    hunkHeader(line, i) || (
                      <div
                        className={`diff-line ${line.kind} ${excludedLine(line) ? 'excluded' : ''}`}
                        key={i}
                      >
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
                )}
          </div>
        )}
      </div>
    </section>
  );
}

const isHunkHeader = (line: DiffLine) => line.kind === 'header' && line.text.startsWith('@@ ');
