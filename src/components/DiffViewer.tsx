import { useMemo, useState } from 'react';
import { Columns2, Rows3, X } from 'lucide-react';
import { parseDiff, splitDiff, type DiffLine } from '../diff';
import type { Diff, FileSelection } from '../types';
import { highlightDiff, highlightSource } from '../syntax';
import { SyntaxTokens } from './SyntaxTokens';
import { ImageComparison } from './ImageComparison';
import { SourcePreview } from './SourcePreview';

interface Props {
  selection: FileSelection;
  diff: Diff | null;
  onClose: () => void;
}

export function DiffViewer({ selection, diff, onClose }: Props) {
  const [split, setSplit] = useState(false);
  const lines = useMemo(
    () => (selection.source === 'untracked' ? [] : parseDiff(diff?.text || '')),
    [diff, selection.source],
  );
  const rows = useMemo(() => splitDiff(lines), [lines]);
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
          <span>
            {selection.source === 'commit' ? 'Committed changes' : `${selection.source} changes`}
          </span>
        </div>
        {!diff?.image && (
          <button title={split ? 'Unified diff' : 'Split diff'} onClick={() => setSplit(!split)}>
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
        ) : split ? (
          rows.map((row, i) => (
            <div className="split-row" key={i}>
              {cell(row.left, 'old')}
              {cell(row.right, 'new')}
            </div>
          ))
        ) : (
          lines.map((line, i) => (
            <div className={`diff-line ${line.kind}`} key={i}>
              <span className="line-number">{line.oldLine}</span>
              <span className="line-number">{line.newLine}</span>
              <span className="diff-sign" aria-hidden="true">
                {sign(line)}
              </span>
              <code className="syntax-code">
                <SyntaxTokens tokens={highlighted[i][line.kind === 'remove' ? 'old' : 'next']} />
              </code>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
