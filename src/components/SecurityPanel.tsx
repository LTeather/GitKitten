import { useEffect, useState } from 'react';
import { ExternalLink, Package, ShieldAlert, ShieldCheck, ScanSearch } from 'lucide-react';
import { api } from '../api';
import type { GitHubRemote } from '../github';
import {
  alertPlace,
  securityAlerts,
  severities,
  severityCounts,
  severityLabels,
  sourceLabels,
  type AlertFilter,
  type AlertSource,
  type Security,
  type SecurityAlert,
} from '../security';
import { errorMessage } from '../types';
import { ChoicePicker } from './ChoicePicker';
import { DateText } from './DateText';
import { ItemCard } from './ItemCard';

interface Props {
  remote: GitHubRemote;
  /** Changes when the panel's refresh button is used. */
  generation: number;
  onLoading: (loading: boolean) => void;
  onError: (message: string) => void;
  onSettings: () => void;
}

const sourceIcons: Record<AlertSource, typeof Package> = {
  dependabot: Package,
  code_scanning: ScanSearch,
};

/**
 * The repository's open Dependabot and code scanning alerts, most severe first.
 * Only shows them: dismissing or fixing one happens on GitHub or in the code.
 */
export function SecurityPanel({ remote, generation, onLoading, onError, onSettings }: Props) {
  const open = (url: string) =>
    void api.openUrl(url).catch((reason) => onError(errorMessage(reason)));
  const [security, setSecurity] = useState<Security | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => onLoading(loading), [loading, onLoading]);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<AlertFilter>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const { owner, repo } = remote;

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void api
      .githubSecurity(owner, repo)
      .then((found) => current && setSecurity(found))
      .catch((reason) => {
        if (!current) return;
        setSecurity(null);
        setError(errorMessage(reason));
      })
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [owner, repo, generation]);

  const alerts = security ? securityAlerts(security, filter) : [];
  const counts = severityCounts(security ? securityAlerts(security) : []);
  const sources: AlertSource[] = filter === 'all' ? ['dependabot', 'code_scanning'] : [filter];
  const web = remote.webUrl ?? `https://github.com/${owner}/${repo}`;
  return (
    <>
      <div className="pr-toolbar issue-toolbar">
        <ChoicePicker
          label="Show alerts from"
          value={filter}
          choices={[
            { value: 'all', label: 'All alerts' },
            { value: 'dependabot', label: 'Dependabot' },
            { value: 'code_scanning', label: 'Code scanning' },
          ]}
          onChange={(value) => setFilter(value as AlertFilter)}
        />
        <button onClick={() => open(`${web}/security`)}>
          <ExternalLink size={13} /> Open on GitHub
        </button>
      </div>
      {security && (
        <ul className="severity-summary" aria-label="Open alerts by severity">
          {severities.map((severity) => (
            <li key={severity} className={`severity-${severity}${counts[severity] ? '' : ' none'}`}>
              <strong>{counts[severity]}</strong> {severityLabels[severity]}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <div className="notice error" role="alert">
          <p>{error}</p>
          <button onClick={onSettings}>GitHub settings</button>
        </div>
      )}
      {security &&
        sources.map(
          (source) =>
            security[source].unavailable && (
              <p key={source} className="notice security-unavailable">
                <strong>{sourceLabels[source]}:</strong> {security[source].unavailable}
              </p>
            ),
        )}
      {loading && !security && <p className="subtle-empty loading-message">Loading alerts…</p>}
      {alerts.map((alert) => {
        const key = `${alert.source}-${alert.number}`;
        const expanded = selected === key;
        return (
          <ItemCard
            key={key}
            icon={
              <ShieldAlert
                size={15}
                className={`state-icon severity-${alert.severity}`}
                aria-hidden="true"
              />
            }
            title={alert.summary}
            open={expanded}
            onToggle={() => setSelected(expanded ? null : key)}
            meta={
              <>
                {alert.subject} · {sourceLabels[alert.source]} ·{' '}
                <DateText value={alert.updated || alert.created} />
              </>
            }
            aside={
              <span className={`severity-badge severity-${alert.severity}`}>
                {severityLabels[alert.severity]}
              </span>
            }
          >
            <AlertDetail alert={alert} onOpen={open} />
          </ItemCard>
        );
      })}
      {security && !alerts.length && !error && (
        <p className="subtle-empty security-clear">
          <ShieldCheck size={16} aria-hidden="true" />
          {sources.every((source) => security[source].unavailable)
            ? 'No alerts could be read.'
            : 'No open alerts.'}
        </p>
      )}
      {security && sources.some((source) => !security[source].complete) && (
        <p className="subtle-empty">
          Showing the first 100 of each kind. Open the repository on GitHub to see the rest.
        </p>
      )}
    </>
  );
}

function AlertDetail({ alert, onOpen }: { alert: SecurityAlert; onOpen: (url: string) => void }) {
  const Icon = sourceIcons[alert.source];
  const place = alertPlace(alert);
  return (
    <div className="pr-detail alert-detail">
      <dl>
        <dt>{alert.source === 'dependabot' ? 'Package' : 'Rule'}</dt>
        <dd>
          <Icon size={13} aria-hidden="true" /> <code>{alert.subject}</code>
          {alert.origin && <span className="subtle"> · {alert.origin}</span>}
        </dd>
        {place && (
          <>
            <dt>{alert.source === 'dependabot' ? 'Manifest' : 'Found in'}</dt>
            <dd>
              <code>{place}</code>
            </dd>
          </>
        )}
        {alert.source === 'dependabot' && (
          <>
            <dt>Fix</dt>
            <dd>
              {alert.fixed_in ? (
                <>
                  Update to <code>{alert.fixed_in}</code> or later
                </>
              ) : (
                'No patched version yet'
              )}
            </dd>
          </>
        )}
        <dt>Opened</dt>
        <dd>
          <DateText value={alert.created} />
        </dd>
      </dl>
      <button onClick={() => onOpen(alert.url)}>
        <ExternalLink size={13} /> View alert #{alert.number} on GitHub
      </button>
    </div>
  );
}
