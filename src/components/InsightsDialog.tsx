import { useMemo } from 'react';
import { busiest, spanDays, summarise, type Insights } from '../insights';
import type { Commit } from '../types';
import { Modal } from './Modal';

interface Props {
  commits: Commit[];
  /** What the loaded history covers, such as a branch or a file. */
  scope: string;
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
  onClose: () => void;
}

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const shortDate = (value: string, year = false) =>
  new Date(value.length === 10 ? `${value}T12:00:00` : value).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(year && { year: 'numeric' }),
  });
const plural = (count: number, word: string) =>
  `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;
const hourLabel = (hour: number) =>
  new Date(2026, 0, 1, hour).toLocaleTimeString(undefined, { hour: 'numeric' });

/**
 * Commit activity and contributors over the history loaded in the graph. Reads
 * nothing more: loading older history here extends the graph too.
 */
export function InsightsDialog({ commits, scope, hasMore, loading, onLoadMore, onClose }: Props) {
  const insights = useMemo(() => summarise(commits), [commits]);
  const peak = busiest(insights);
  return (
    <Modal title="Repository insights" className="insights-dialog" onClose={onClose}>
      <p className="dialog-description">
        From the {plural(commits.length, 'commit')} loaded in History{scope ? ` for ${scope}` : ''}.
        Merge commits are not counted.
      </p>
      {!insights.commits ? (
        <p className="subtle-empty">No commits to summarise yet.</p>
      ) : (
        <div className="insights-body">
          <dl className="insights-stats">
            <div>
              <dt>Commits</dt>
              <dd>{insights.commits.toLocaleString()}</dd>
            </div>
            <div>
              <dt>Contributors</dt>
              <dd>{(insights.contributors.length + insights.others.people).toLocaleString()}</dd>
            </div>
            <div>
              <dt>Span</dt>
              <dd>{plural(spanDays(insights), 'day')}</dd>
            </div>
            {peak && (
              <div>
                <dt>Busiest</dt>
                <dd>
                  {days[peak.day].slice(0, 3)} {hourLabel(peak.hour)}
                </dd>
              </div>
            )}
          </dl>
          <WeeklyActivity insights={insights} />
          <WhenChart insights={insights} />
          <Contributors insights={insights} />
        </div>
      )}
      <div className="modal-actions">
        {hasMore && (
          <button disabled={loading} onClick={onLoadMore}>
            {loading ? 'Loading older commits…' : 'Load older commits'}
          </button>
        )}
        <button className="primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}

function WeeklyActivity({ insights }: { insights: Insights }) {
  const max = Math.max(1, ...insights.weeks);
  const { weekStarts, weeks } = insights;
  const label = `Commits per week from ${shortDate(weekStarts[0])} to ${shortDate(
    weekStarts.at(-1)!,
    true,
  )}, at most ${max} in a week.`;
  return (
    <section className="insights-section" aria-label="Commits per week">
      <h3>
        Commits per week
        <small>
          {plural(weeks.length, 'week')} · up to {max} a week
        </small>
      </h3>
      {/* Few weeks keep narrow bars, newest at the right like the rest. */}
      <div className="insights-weeks" style={{ maxWidth: Math.max(200, weeks.length * 30) }}>
        <div className="insights-bars" role="img" aria-label={label}>
          {weeks.map((count, index) => (
            <span
              key={weekStarts[index]}
              className="insights-bar"
              data-tooltip={`Week of ${shortDate(weekStarts[index], true)}: ${plural(count, 'commit')}`}
            >
              <span style={{ height: count ? `${Math.max(4, (count / max) * 100)}%` : 0 }} />
            </span>
          ))}
        </div>
        <div className="insights-axis" aria-hidden="true">
          <span>{shortDate(weekStarts[0], true)}</span>
          <span>{shortDate(weekStarts.at(-1)!, true)}</span>
        </div>
      </div>
    </section>
  );
}

function WhenChart({ insights }: { insights: Insights }) {
  const max = Math.max(1, ...insights.hours.flat());
  return (
    <section className="insights-section" aria-label="When commits are made">
      <h3>
        When commits are made
        <small>your local time</small>
      </h3>
      <div className="insights-hours" role="img" aria-label="Commits by weekday and hour">
        {insights.hours.map((row, day) => (
          <div key={day} className="insights-hour-row">
            <span className="insights-day">{days[day].slice(0, 3)}</span>
            {row.map((count, hour) => (
              <span
                key={hour}
                className="insights-cell"
                data-tooltip={`${days[day]}, ${hourLabel(hour)}: ${plural(count, 'commit')}`}
              >
                {count > 0 && (
                  <span style={{ transform: `scale(${0.3 + 0.7 * Math.sqrt(count / max)})` }} />
                )}
              </span>
            ))}
          </div>
        ))}
        <div className="insights-hour-row insights-hour-axis" aria-hidden="true">
          <span className="insights-day" />
          {Array.from({ length: 24 }, (_, hour) => (
            <span key={hour} className="insights-cell">
              {hour % 6 === 0 ? hourLabel(hour) : ''}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function Contributors({ insights }: { insights: Insights }) {
  const top = insights.contributors[0]?.commits ?? 1;
  return (
    <section className="insights-section" aria-label="Contributors">
      <h3>
        Contributors
        <small>by commits</small>
      </h3>
      <table className="insights-people">
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Commits</th>
            <th scope="col" aria-label="Share" />
            <th scope="col">Last commit</th>
          </tr>
        </thead>
        <tbody>
          {insights.contributors.map((person) => (
            <tr key={person.email || person.name}>
              <th scope="row" title={person.email}>
                {person.name}
              </th>
              <td>{person.commits.toLocaleString()}</td>
              <td className="insights-share" aria-hidden="true">
                <span style={{ width: `${(person.commits / top) * 100}%` }} />
              </td>
              <td>{shortDate(person.last, true)}</td>
            </tr>
          ))}
          {insights.others.people > 0 && (
            <tr className="insights-others">
              <th scope="row">
                {insights.others.people === 1
                  ? '1 other person'
                  : `${insights.others.people.toLocaleString()} other people`}
              </th>
              <td>{insights.others.commits.toLocaleString()}</td>
              <td />
              <td />
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}
