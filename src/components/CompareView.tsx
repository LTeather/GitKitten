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
  /** The branch changes would go into, and the branch being compared; no head means
   * the working files. */
  base: string;
  head: string | null;
  /** Compare from `base` itself rather than the merge base, as for commits or tags. */
  direct?: boolean;
  selectedPath?: string;
  onFile: (file: FileSelection) => void;
  onCommit: (oid: string) => void;
  onSwap: () => void;
  onClose: () => void;
}

/** A branch or tag by its short name, and a commit by its short SHA. */
const named = (ref: string) => (/^[0-9a-f]{40}$/.test(ref) ? ref.slice(0, 7) : shortRef(ref));

/**
 * What one branch has that another lacks, as a pull request would show it; or,
 * directly, what changed between two commits, a tag, or a commit and the working files.
 */
export function CompareView({
  path,
  base,
  head,
  direct = false,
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
      .compare(path, base, head, direct)
      .then((value) => current && setComparison(value))
      .catch((reason) => current && setError(errorMessage(reason)));
    return () => {
      current = false;
    };
  }, [path, base, head, direct]);
  const range = comparison?.from
    ? `${comparison.from}..${comparison.working ? '' : comparison.head}`
    : null;
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const [from, to] = [named(base), head === null ? 'Working files' : named(head)];
  const branches = !direct && head !== null;
  return (
    <div className="compare-view">
      <div className="inspector-title">
        <GitCompareArrows size={17} />
        <h3>{branches ? 'Compare branches' : 'Compare changes'}</h3>
        <button aria-label="Close comparison" data-tooltip="Close comparison" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <div className="compare-refs">
        <code>{to}</code>
        <span>{branches ? 'into' : 'since'}</span>
        <code>{from}</code>
        {head !== null && (
          <button
            aria-label={branches ? 'Swap branches' : 'Swap sides'}
            data-tooltip={branches ? 'Swap branches' : 'Swap sides'}
            onClick={onSwap}
          >
            <ArrowLeftRight size={14} />
          </button>
        )}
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
            {comparison.working
              ? `Your working files compared with ${from}, ${plural(comparison.ahead.length, 'commit')} later.`
              : comparison.ahead.length || comparison.behind.length
                ? `${to} has ${plural(comparison.ahead.length, 'commit')} that ${from} does not, and is ${plural(comparison.behind.length, 'commit')} behind it.`
                : `${to} and ${from} are the same.`}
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
            {!comparison.ahead.length && (
              <p className="subtle-empty">{branches ? 'No commits to bring in.' : 'No commits.'}</p>
            )}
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
