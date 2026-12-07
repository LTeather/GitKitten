import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../api';
import { displayPath } from '../paths';
import { highlightSource, type SyntaxToken } from '../syntax';
import { timeAgo } from '../time';
import { errorMessage, type Blame } from '../types';
import { SyntaxTokens } from './SyntaxTokens';

const ZERO = '0'.repeat(40);
/** Beyond this, lines are shown without syntax colours to stay quick. */
const HIGHLIGHT_LINES = 2000;

interface Props {
  path: string;
  file: string;
  onSelectCommit: (oid: string) => void;
  onClose: () => void;
}

/** Who last changed each line of a file, grouped into runs of the same commit. */
export function BlameView({ path, file, onSelectCommit, onClose }: Props) {
  const [blame, setBlame] = useState<Blame | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setBlame(null);
    setError('');
    api
      .blame(path, file)
      .then((result) => current && setBlame(result))
      .catch((caught) => current && setError(errorMessage(caught)));
    return () => {
      current = false;
    };
  }, [path, file]);

  const tokens = useMemo<SyntaxToken[][]>(
    () =>
      blame && blame.lines.length <= HIGHLIGHT_LINES
        ? blame.lines.map((line) => highlightSource(line.text, file))
        : [],
    [blame, file],
  );

  return (
    <section className="diff-viewer blame-view" aria-label="Blame">
      <div className="diff-heading">
        <div>
          <strong>{displayPath(file)}</strong>
          <span className="diff-subtitle">Blame · who last changed each line</span>
        </div>
        <button aria-label="Close blame" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className="diff-content">
        {error ? (
          <div className="empty-state">{error}</div>
        ) : !blame ? (
          <div className="empty-state loading-message">Loading blame…</div>
        ) : (
          <div className="diff-code blame-code">
            {blame.lines.map((line, index) => {
              const commit = blame.commits[line.oid];
              // Only the first line of a run names its commit.
              const starts = index === 0 || blame.lines[index - 1].oid !== line.oid;
              const uncommitted = line.oid === ZERO;
              return (
                <div className={`blame-line ${starts ? 'starts' : ''}`} key={index}>
                  {starts ? (
                    uncommitted ? (
                      <span className="blame-commit uncommitted">Not committed yet</span>
                    ) : (
                      <button
                        className="blame-commit"
                        data-tooltip={commit?.summary}
                        onClick={() => onSelectCommit(line.oid)}
                      >
                        <code>{line.oid.slice(0, 7)}</code>
                        <span className="blame-author">{commit?.author}</span>
                        <span className="blame-age">
                          {commit ? timeAgo(commit.time * 1000) : ''}
                        </span>
                      </button>
                    )
                  ) : (
                    <span className="blame-commit" aria-hidden="true" />
                  )}
                  <span className="line-number">{index + 1}</span>
                  <code className="syntax-code">
                    <SyntaxTokens tokens={tokens[index] ?? [line.text]} />
                  </code>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
