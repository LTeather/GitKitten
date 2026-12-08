import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { api } from '../api';
import { displayPath } from '../paths';
import { highlightSource, type SyntaxToken } from '../syntax';
import { timeAgo } from '../time';
import { errorMessage, type Blame } from '../types';
import { ContextMenu, useContextMenu } from './ContextMenu';
import { SyntaxTokens } from './SyntaxTokens';

const ZERO = '0'.repeat(40);
/** Beyond this, lines are shown without syntax colours to stay quick. */
const HIGHLIGHT_LINES = 2000;

/** A version of a file, and the line to show when returning to it. */
interface Version {
  file: string;
  /** The commit it is from; the working file when absent. */
  oid?: string;
  line?: number;
}

interface Props {
  path: string;
  file: string;
  /** Start from the file as it was in this commit. */
  oid?: string;
  onSelectCommit: (oid: string) => void;
  onCopy: (text: string, what: string) => void;
  /** Open a line of the working file in the user's editor. */
  editor: { name: string; disabled?: string | false; open: (line: number) => void };
  onClose: () => void;
}

/** Who last changed each line of a file, grouped into runs of the same commit. */
export function BlameView({ path, file, oid, onSelectCommit, onCopy, editor, onClose }: Props) {
  // Going back past a change adds the version before it; Back removes it.
  const [versions, setVersions] = useState<Version[]>([{ file, oid }]);
  const shown = versions[versions.length - 1];
  const [blame, setBlame] = useState<Blame | null>(null);
  const [error, setError] = useState('');
  const content = useRef<HTMLDivElement>(null);
  const menus = useContextMenu();
  useEffect(() => {
    let current = true;
    setBlame(null);
    setError('');
    api
      .blame(path, shown.file, shown.oid)
      .then((result) => current && setBlame(result))
      .catch((caught) => current && setError(errorMessage(caught)));
    return () => {
      current = false;
    };
  }, [path, shown.file, shown.oid]);
  // Stay near the line the user came from.
  useLayoutEffect(() => {
    const rows = content.current?.querySelectorAll('.blame-line');
    if (blame && shown.line && rows?.length)
      rows[Math.min(shown.line, rows.length) - 1].scrollIntoView({ block: 'center' });
  }, [blame]);

  function lineMenu(index: number, event: MouseEvent<HTMLElement>) {
    const { oid } = blame!.lines[index];
    const previous = blame!.commits[oid]?.previous;
    const line = index + 1;
    menus.open(event, `Actions for line ${line}`, [
      {
        label: 'Blame before this change',
        disabled: !previous && 'This line is as old as the file.',
        onSelect: () =>
          previous &&
          setVersions([...versions.slice(0, -1), { ...shown, line }, { ...previous, line }]),
      },
      ...(oid === ZERO
        ? []
        : [
            { label: 'Show commit', onSelect: () => onSelectCommit(oid) },
            { label: 'Copy commit ID', onSelect: () => onCopy(oid, 'commit ID') },
          ]),
      // Lines of an older version are somewhere else in the working file.
      ...(shown.oid
        ? []
        : [
            'separator' as const,
            {
              label: `Open line ${line} in ${editor.name}`,
              disabled: editor.disabled,
              onSelect: () => editor.open(line),
            },
          ]),
    ]);
  }

  const tokens = useMemo<SyntaxToken[][]>(
    () =>
      blame && blame.lines.length <= HIGHLIGHT_LINES
        ? blame.lines.map((line) => highlightSource(line.text, shown.file))
        : [],
    [blame, shown.file],
  );

  return (
    <section className="diff-viewer blame-view" aria-label="Blame">
      <div className="diff-heading">
        <div>
          <strong>{displayPath(shown.file)}</strong>
          <span className="diff-subtitle">
            {shown.oid
              ? `Blame as of ${shown.oid.slice(0, 7)}`
              : 'Blame · who last changed each line'}
            {blame?.ignoring && ' · skips commits in .git-blame-ignore-revs'}
            {' · right-click a line to look further back'}
          </span>
        </div>
        {versions.length > 1 && (
          <button
            aria-label="Back to the later version"
            data-tooltip="Back to the later version"
            onClick={() => setVersions(versions.slice(0, -1))}
          >
            <ArrowLeft size={16} />
          </button>
        )}
        <button aria-label="Close blame" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className="diff-content" ref={content}>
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
                <div
                  className={`blame-line ${starts ? 'starts' : ''}`}
                  key={index}
                  onContextMenu={(event) => lineMenu(index, event)}
                >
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
      <ContextMenu menu={menus.menu} onClose={menus.close} />
    </section>
  );
}
