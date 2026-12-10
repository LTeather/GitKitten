import { describe, expect, it } from 'vitest';
import {
  alertPlace,
  mergeSecurityItems,
  SECURITY_INBOX_LIMIT,
  securityAlerts,
  securityInboxItems,
  severityCounts,
  type Security,
  type SecurityAlert,
} from './security';
import { inboxKey, inboxRows, type Inbox } from './inbox';

const alert = (
  number: number,
  severity: SecurityAlert['severity'],
  source: SecurityAlert['source'] = 'dependabot',
  updated = '2026-12-01T00:00:00Z',
): SecurityAlert => ({
  source,
  number,
  severity,
  summary: `Problem ${number}`,
  subject: `package-${number}`,
  origin: null,
  path: null,
  line: null,
  fixed_in: null,
  url: `https://github.com/cat/kitten/security/${number}`,
  created: updated,
  updated,
});
const security = (dependabot: SecurityAlert[], code: SecurityAlert[] = []): Security => ({
  dependabot: { alerts: dependabot, unavailable: null, complete: true },
  code_scanning: { alerts: code, unavailable: null, complete: true },
});

describe('security alerts', () => {
  it('puts both kinds together, most severe and then newest first', () => {
    const found = security(
      [alert(1, 'low'), alert(2, 'high', 'dependabot', '2026-11-01T00:00:00Z')],
      [
        alert(3, 'high', 'code_scanning', '2026-12-05T00:00:00Z'),
        alert(4, 'critical', 'code_scanning'),
      ],
    );
    expect(securityAlerts(found).map((item) => item.number)).toEqual([4, 3, 2, 1]);
    expect(securityAlerts(found, 'dependabot').map((item) => item.number)).toEqual([2, 1]);
    expect(severityCounts(securityAlerts(found))).toEqual({
      critical: 1,
      high: 2,
      medium: 0,
      low: 1,
    });
  });

  it('says where an alert was found', () => {
    expect(alertPlace(alert(1, 'low'))).toBe('');
    expect(alertPlace({ ...alert(1, 'low'), path: 'src/a.ts', line: 3 })).toBe('src/a.ts:3');
    expect(alertPlace({ ...alert(1, 'low'), path: 'package-lock.json' })).toBe('package-lock.json');
  });

  it('sends only urgent alerts to the inbox, apart from issues with the same number', () => {
    const items = securityInboxItems(
      'cat/kitten',
      security([alert(7, 'critical'), alert(8, 'medium')], [alert(7, 'high', 'code_scanning')]),
    );
    expect(items.map((item) => [item.number, item.alert?.source])).toEqual([
      [7, 'dependabot'],
      [7, 'code_scanning'],
    ]);
    const issue = { ...items[0], alert: undefined, pull: false };
    const keys = new Set([...items, issue].map(inboxKey));
    expect(keys.size).toBe(3);
    const inbox: Inbox = {
      reviews: [],
      failing: [],
      changes: [],
      security: items,
      mentions: [],
      assigned: [issue],
    };
    expect(inboxRows(inbox).map((row) => [row.kind, row.items.length])).toEqual([
      ['security', 2],
      ['assigned', 1],
    ]);
  });

  it('keeps the inbox to the most urgent alerts across repositories', () => {
    const many = Array.from({ length: SECURITY_INBOX_LIMIT }, (_, i) => alert(i + 1, 'high'));
    const merged = mergeSecurityItems([
      securityInboxItems('cat/a', security(many)),
      securityInboxItems('cat/b', security([alert(99, 'critical')])),
    ]);
    expect(merged).toHaveLength(SECURITY_INBOX_LIMIT);
    expect(merged[0]).toMatchObject({ repo: 'cat/b', number: 99 });
  });
});
