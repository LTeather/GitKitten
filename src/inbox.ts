// What waits on GitHub for the signed-in person, as the toolbar's bell lists it.

export interface InboxItem {
  /** `owner/name`. */
  repo: string;
  number: number;
  title: string;
  /** A pull request rather than an issue. */
  pull: boolean;
  /** When it last changed (ISO 8601). */
  updated: string;
  author: string | null;
  /** A security alert rather than an issue or pull request. */
  alert?: {
    source: 'dependabot' | 'code_scanning';
    severity: 'critical' | 'high' | 'medium' | 'low';
    url: string;
  };
}
export interface Inbox {
  reviews: InboxItem[];
  failing: InboxItem[];
  changes: InboxItem[];
  /** Urgent alerts in recent repositories, read beside GitHub's searches. */
  security?: InboxItem[];
  mentions: InboxItem[];
  assigned: InboxItem[];
}
export type InboxKind = keyof Inbox;

/** The inbox's sections, most pressing first. */
export const inboxSections: { kind: InboxKind; title: string }[] = [
  { kind: 'reviews', title: 'Waiting for your review' },
  { kind: 'failing', title: 'Your pull requests with failing checks' },
  { kind: 'changes', title: 'Changes requested on your pull requests' },
  { kind: 'security', title: 'Security alerts in your repositories' },
  { kind: 'mentions', title: 'Mentioning you' },
  { kind: 'assigned', title: 'Assigned to you' },
];

/** An item's identity; alerts have their own numbers, apart from issues'. */
export const inboxKey = (item: InboxItem) =>
  item.alert ? `${item.repo}!${item.alert.source}-${item.number}` : `${item.repo}#${item.number}`;
const key = inboxKey;

/**
 * Each item once, in the first section it belongs to: a pull request that needs
 * your review and mentions you is listed only for the review.
 */
export function inboxRows(inbox: Inbox) {
  const seen = new Set<string>();
  return inboxSections
    .map(({ kind, title }) => ({
      kind,
      title,
      items: (inbox[kind] ?? []).filter((item) => {
        if (seen.has(key(item))) return false;
        seen.add(key(item));
        return true;
      }),
    }))
    .filter((section) => section.items.length > 0);
}

/** How many items need attention: the badge on the bell. */
export const inboxCount = (inbox: Inbox) =>
  inboxRows(inbox).reduce((total, section) => total + section.items.length, 0);

/** Items that changed since the inbox was last opened, by key and update time. */
export function unseenCount(inbox: Inbox, seen: Record<string, string>) {
  return inboxRows(inbox)
    .flatMap((section) => section.items)
    .filter((item) => seen[key(item)] !== item.updated).length;
}
/** Items marked read as they are now: a later change makes them unread again. */
export const seenState = (items: InboxItem[]): Record<string, string> =>
  Object.fromEntries(items.map((item) => [key(item), item.updated]));

const storageKey = (login: string) => `gitkitten-inbox-seen:${login}`;
/** Read marks kept at most; the oldest go first. */
const SEEN_LIMIT = 500;
/** When each listed item was last seen, kept on this device; never item text. */
export function loadInboxSeen(login: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(login)) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  } catch {
    return {};
  }
}
export function saveInboxSeen(login: string, seen: Record<string, string>) {
  try {
    localStorage.setItem(
      storageKey(login),
      JSON.stringify(Object.fromEntries(Object.entries(seen).slice(-SEEN_LIMIT))),
    );
  } catch {
    // Without storage, the badge counts everything again next time.
  }
}

/**
 * The inbox without the items dismissed as they are now: one that changes on
 * GitHub after being dismissed comes back.
 */
export function withoutDismissed(inbox: Inbox, dismissed: Record<string, string>): Inbox {
  const kept = (items: InboxItem[] = []) =>
    items.filter((item) => dismissed[key(item)] !== item.updated);
  return {
    reviews: kept(inbox.reviews),
    failing: kept(inbox.failing),
    changes: kept(inbox.changes),
    security: kept(inbox.security),
    mentions: kept(inbox.mentions),
    assigned: kept(inbox.assigned),
  };
}

const dismissedKey = (login: string) => `gitkitten-inbox-dismissed:${login}`;
/** Items dismissed from the inbox, kept on this device by key and update time only. */
export function loadInboxDismissed(login: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(dismissedKey(login)) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  } catch {
    return {};
  }
}
export function saveInboxDismissed(login: string, dismissed: Record<string, string>) {
  try {
    localStorage.setItem(
      dismissedKey(login),
      JSON.stringify(Object.fromEntries(Object.entries(dismissed).slice(-SEEN_LIMIT))),
    );
  } catch {
    // Without storage, dismissed items come back next time.
  }
}
