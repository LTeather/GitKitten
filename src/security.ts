// A repository's open security alerts, as `github_security` reports them.
import type { InboxItem } from './inbox';

export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type AlertSource = 'dependabot' | 'code_scanning';

export interface SecurityAlert {
  source: AlertSource;
  number: number;
  severity: Severity;
  /** The advisory's summary or the rule's description. */
  summary: string;
  /** The vulnerable package or the rule's ID. */
  subject: string;
  /** The package's ecosystem, or the tool that found the problem. */
  origin: string | null;
  path: string | null;
  line: number | null;
  /** The first version that fixes a vulnerable package. */
  fixed_in: string | null;
  url: string;
  created: string;
  updated: string;
}
export interface SecuritySource {
  alerts: SecurityAlert[];
  /** Why GitHub would not list them: turned off, not set up or no access. */
  unavailable: string | null;
  /** Whether every open alert is listed. */
  complete: boolean;
}
export interface Security {
  dependabot: SecuritySource;
  code_scanning: SecuritySource;
}

export const severities: Severity[] = ['critical', 'high', 'medium', 'low'];
export const severityLabels: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};
export const sourceLabels: Record<AlertSource, string> = {
  dependabot: 'Dependabot',
  code_scanning: 'Code scanning',
};

export type AlertFilter = 'all' | AlertSource;

/** Both kinds together, most severe first, then the most recently changed. */
export function securityAlerts(security: Security, filter: AlertFilter = 'all') {
  const sources: AlertSource[] = filter === 'all' ? ['dependabot', 'code_scanning'] : [filter];
  return sources
    .flatMap((source) => security[source].alerts)
    .sort(
      (a, b) =>
        severities.indexOf(a.severity) - severities.indexOf(b.severity) ||
        b.updated.localeCompare(a.updated),
    );
}

/** How many open alerts there are of each severity. */
export function severityCounts(alerts: SecurityAlert[]) {
  const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const alert of alerts) counts[alert.severity]++;
  return counts;
}

/** Where an alert was found, in words: `package-lock.json` or `src/page.ts:12`. */
export function alertPlace(alert: SecurityAlert) {
  if (!alert.path) return '';
  return alert.line ? `${alert.path}:${alert.line}` : alert.path;
}

/** Only these are serious enough to wait in the inbox. */
const URGENT: Severity[] = ['critical', 'high'];
/** At most this many security items in the inbox. */
export const SECURITY_INBOX_LIMIT = 20;

/** The urgent alerts of a repository (`owner/name`), as inbox items. */
export function securityInboxItems(repo: string, security: Security): InboxItem[] {
  return securityAlerts(security)
    .filter((alert) => URGENT.includes(alert.severity))
    .map((alert) => ({
      repo,
      number: alert.number,
      title: `${alert.subject}: ${alert.summary}`,
      pull: false,
      updated: alert.updated || alert.created,
      author: null,
      alert: { source: alert.source, severity: alert.severity, url: alert.url },
    }));
}

/** Urgent alerts across repositories: the most severe, then the newest, first. */
export function mergeSecurityItems(lists: InboxItem[][]) {
  const rank = (item: InboxItem) => severities.indexOf(item.alert?.severity ?? 'low');
  return lists
    .flat()
    .sort((a, b) => rank(a) - rank(b) || b.updated.localeCompare(a.updated))
    .slice(0, SECURITY_INBOX_LIMIT);
}
