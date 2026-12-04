import { useMemo, useRef, useState, type MouseEvent } from 'react';
import { GitCommitHorizontal } from 'lucide-react';
import { laneColors, layoutGraph } from '../graph';
import { shortRef, type Commit, type Reference } from '../types';

const ROW_HEIGHT = 46;
const x = (lane: number) => 20 + lane * 18;

interface Props {
  commits: Commit[];
  references: Reference[];
  selected: string | null;
  onSelect: (oid: string) => void;
  hasMore: boolean;
  onLoadMore: () => void;
  loading: boolean;
  query: string;
  /** Right-click on a commit row. */
  onCommitMenu: (commit: Commit, event: MouseEvent<HTMLElement>) => void;
  /** Right-click on a branch or tag label within a row. */
  onRefMenu: (ref: Reference, event: MouseEvent<HTMLElement>) => void;
}

export function CommitGraph({
  commits,
  references,
  selected,
  onSelect,
  hasMore,
  onLoadMore,
  loading,
  query,
  onCommitMenu,
  onRefMenu,
}: Props) {
  const rows = useMemo(() => layoutGraph(commits), [commits]);
  const scroll = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 8);
  const count = Math.ceil((scroll.current?.clientHeight || 900) / ROW_HEIGHT) + 16;
  const graphWidth = Math.max(
    90,
    Math.min(340, Math.max(0, ...rows.map((r) => r.before.length)) * 18 + 30),
  );
  const matching = (commit: Commit) =>
    `${commit.subject} ${commit.author} ${commit.oid}`.toLowerCase().includes(query.toLowerCase());
  const matchCount = query ? commits.filter(matching).length : 0;

  function selectNext(direction: number) {
    const current = commits.findIndex((c) => c.oid === selected);
    const index = Math.max(0, Math.min(commits.length - 1, current + direction));
    if (commits[index]) {
      onSelect(commits[index].oid);
      scroll.current?.scrollTo({ top: Math.max(0, index * ROW_HEIGHT - 100) });
    }
  }

  return (
    <div className="history-panel">
      <div className="table-heading">
        <span>GRAPH & COMMIT</span>
        <span>AUTHOR</span>
        <span>DATE</span>
      </div>
      {query && (
        <div className="search-summary">
          {matchCount} matches in loaded history.{' '}
          <button
            onClick={() => {
              const index = commits.findIndex(matching);
              if (index >= 0) {
                onSelect(commits[index].oid);
                scroll.current?.scrollTo({ top: index * ROW_HEIGHT });
              }
            }}
          >
            Jump to first
          </button>
        </div>
      )}
      <div
        className="graph-scroll"
        ref={scroll}
        tabIndex={0}
        aria-label="Commit history"
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            selectNext(event.key === 'ArrowDown' ? 1 : -1);
          }
        }}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      >
        <div style={{ height: commits.length * ROW_HEIGHT, position: 'relative', minWidth: 550 }}>
          {commits.slice(start, start + count).map((commit, offset) => {
            const index = start + offset;
            const row = rows[index];
            const labels = references.filter((ref) => ref.oid === commit.oid);
            return (
              <button
                key={commit.oid}
                className={`commit-row ${selected === commit.oid ? 'selected' : ''} ${query && !matching(commit) ? 'dimmed' : ''}`}
                style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
                onClick={() => onSelect(commit.oid)}
                onContextMenu={(event) => onCommitMenu(commit, event)}
                aria-pressed={selected === commit.oid}
                aria-haspopup="menu"
              >
                <svg
                  className="graph-art"
                  width={graphWidth}
                  height={ROW_HEIGHT}
                  aria-hidden="true"
                >
                  {row.before.map(
                    (oid, lane) =>
                      oid && (
                        <path
                          key={`top-${lane}`}
                          d={`M ${x(lane)} 0 L ${x(lane)} 23`}
                          stroke={laneColors[lane % laneColors.length]}
                          strokeWidth="2"
                          fill="none"
                        />
                      ),
                  )}
                  {row.edges.map((edge, i) => (
                    <path
                      key={i}
                      d={`M ${x(edge.from)} 23 C ${x(edge.from)} 40, ${x(edge.to)} 34, ${x(edge.to)} 46`}
                      stroke={laneColors[edge.color % laneColors.length]}
                      strokeWidth="2"
                      fill="none"
                    />
                  ))}
                  <circle
                    cx={x(row.lane)}
                    cy="23"
                    r={selected === commit.oid ? 6 : 4.5}
                    fill={laneColors[row.color % laneColors.length]}
                    stroke="var(--surface)"
                    strokeWidth="2"
                  />
                </svg>
                <span className="commit-summary">
                  <span className="ref-labels">
                    {labels.map((ref) => (
                      <span
                        className={`ref-label ${ref.current ? 'current' : ''}`}
                        key={ref.name}
                        onContextMenu={(event) => onRefMenu(ref, event)}
                      >
                        {shortRef(ref.name)}
                      </span>
                    ))}
                  </span>
                  <span className="commit-subject">{commit.subject}</span>
                </span>
                <span className="commit-author">{commit.author}</span>
                <time data-tooltip={commit.date}>
                  {new Date(commit.date).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })}
                </time>
              </button>
            );
          })}
        </div>
        {!commits.length && (
          <div className="empty-state">
            <GitCommitHorizontal size={36} />
            <h3>A fresh start</h3>
            <p>Your commits will appear here.</p>
          </div>
        )}
        {hasMore && (
          <button className="load-more" disabled={loading} onClick={onLoadMore}>
            {loading ? 'Loading history…' : 'Load older commits'}
          </button>
        )}
      </div>
      <div className="panel-footer">
        <span>
          <i className="status-dot" /> {commits.length.toLocaleString()} commits loaded
        </span>
        <span>↑ ↓ navigate · click to inspect</span>
      </div>
    </div>
  );
}
