import { useEffect, useState } from 'react';
import { ArrowLeftRight, GitCompareArrows, X } from 'lucide-react';
import { api } from '../api';
import { errorMessage, shortRef, type Comparison, type FileSelection } from '../types';
import { FileIcon } from './FileIcon';
import { FileStatusIcon } from './FileStatusIcon';
import { LineCounts, totalLines } from './LineCounts';
import { displayPath } from '../paths';

interface Props {
  path: string;
  /** The branch changes would go into, and the branch being compared. */
  base: string;
  head: string;
  selectedPath?: string;
  onFile: (file: FileSelection) => void;
  onCommit: (oid: string) => void;
  onSwap: () => void;
  onClose: () => void;
}

/** What one branch has that another lacks, as a pull request would show it. */
export function CompareView({
  path,
  base,
  head,
  selectedPath,
  onFile,
  onCommit,
  onSwap,
  onClose,
}: Props) {
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setComparison(null);
    setError('');
    void api
      .compare(path, base, head)
      .then((value) => current && setComparison(value))
      .catch((reason) => current && setError(errorMessage(reason)));
    return () => {
      current = false;
    };
  }, [path, base, head]);
  const range = comparison?.mergeBase ? `${comparison.mergeBase}..${comparison.head}` : null;
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  return (
    <div className="compare-view">
      <div className="inspector-title">
        <GitCompareArrows size={17} />
        <h3>Compare branches</h3>
        <button aria-label="Close comparison" data-tooltip="Close comparison" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <div className="compare-refs">
        <code>{shortRef(head)}</code>
        <span>into</span>
        <code>{shortRef(base)}</code>
        <button aria-label="Swap branches" data-tooltip="Swap branches" onClick={onSwap}>
          <ArrowLeftRight size={14} />
        </button>
      </div>
      {error ? (
        <p className="subtle-empty" role="alert">
          {error}
        </p>
      ) : !comparison ? (
        <p className="subtle-empty loading-message">Comparing…</p>
      ) : (
        <>
          <p className="compare-summary" role="status">
            {comparison.ahead.length || comparison.behind.length
              ? `${shortRef(head)} has ${plural(comparison.ahead.length, 'commit')} that ${shortRef(base)} does not, and is ${plural(comparison.behind.length, 'commit')} behind it.`
              : `${shortRef(head)} and ${shortRef(base)} are the same.`}
            {!comparison.mergeBase && ' They share no history.'}
          </p>
          <div className="section-heading">
            <span>
              COMMITS <b>{comparison.ahead.length}</b>
            </span>
          </div>
          <div className="compare-commits" role="list" aria-label="Commits to compare">
            {comparison.ahead.map((commit) => (
              <button
                role="listitem"
                key={commit.oid}
                className="compare-commit"
                onClick={() => onCommit(commit.oid)}
              >
                <span className="compare-commit-subject">{commit.subject}</span>
                <small>
                  {commit.author} · <code>{commit.oid.slice(0, 7)}</code>
                </small>
              </button>
            ))}
            {!comparison.ahead.length && <p className="subtle-empty">No commits to bring in.</p>}
          </div>
          <div className="section-heading">
            <span>
              CHANGED FILES <b>{comparison.files.length}</b>
            </span>
            <LineCounts {...totalLines(comparison.files)} />
          </div>
          <div className="historical-files" role="region" aria-label="Compared files">
            {comparison.files.map((file) => (
              <button
                className={`historical-file${file.path === selectedPath ? ' selected' : ''}`}
                key={file.path}
                data-file={file.path}
                disabled={!range}
                onClick={() => range && onFile({ file, source: 'compare', oid: range })}
              >
                <FileIcon path={file.path} />
                <span className="historical-file-name">{displayPath(file.path)}</span>
                <LineCounts additions={file.additions} deletions={file.deletions} />
                <FileStatusIcon file={file} />
              </button>
            ))}
            {!comparison.files.length && <p className="subtle-empty">No file changes.</p>}
          </div>
        </>
      )}
    </div>
  );
}
