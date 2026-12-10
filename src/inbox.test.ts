import { beforeEach, describe, expect, it } from 'vitest';
import {
  inboxCount,
  inboxRows,
  loadInboxDismissed,
  saveInboxDismissed,
  seenState,
  unseenCount,
  withoutDismissed,
  type Inbox,
  type InboxItem,
} from './inbox';

const item = (number: number, updated = '2026-01-01T00:00:00Z'): InboxItem => ({
  repo: 'cat/kitten',
  number,
  title: `Item ${number}`,
  pull: true,
  updated,
  author: 'tom',
});
const inbox = (parts: Partial<Inbox>): Inbox => ({
  reviews: [],
  failing: [],
  changes: [],
  mentions: [],
  assigned: [],
  ...parts,
});

describe('inbox', () => {
  it('lists each item once, in its most pressing section', () => {
    const rows = inboxRows(inbox({ reviews: [item(1)], mentions: [item(1), item(2)] }));
    expect(rows.map((row) => [row.kind, row.items.map((found) => found.number)])).toEqual([
      ['reviews', [1]],
      ['mentions', [2]],
    ]);
    expect(inboxCount(inbox({ reviews: [item(1)], mentions: [item(1), item(2)] }))).toBe(2);
  });
  it('counts items that are new or changed since they were seen', () => {
    const before = inbox({ reviews: [item(1)], assigned: [item(2)] });
    const seen = seenState(inboxRows(before).flatMap((section) => section.items));
    expect(unseenCount(before, seen)).toBe(0);
    const after = inbox({
      reviews: [item(1, '2026-02-01T00:00:00Z')],
      assigned: [item(2), item(3)],
    });
    expect(unseenCount(after, seen)).toBe(2);
  });
});

describe('dismissing inbox items', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    globalThis.localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    } as Storage;
  });
  it('hides an item until it changes again, and keeps only keys and times', () => {
    const before = inbox({ reviews: [item(1)], assigned: [item(2)] });
    const dismissed = seenState([item(1)]);
    expect(dismissed).toEqual({ 'cat/kitten#1': '2026-01-01T00:00:00Z' });
    expect(inboxRows(withoutDismissed(before, dismissed)).map((row) => row.kind)).toEqual([
      'assigned',
    ]);
    const changed = inbox({ reviews: [item(1, '2026-02-01T00:00:00Z')] });
    expect(inboxCount(withoutDismissed(changed, dismissed))).toBe(1);
  });

  it('survives reloading, and ignores stored values that are not times', () => {
    saveInboxDismissed('tom', { 'cat/kitten#1': '2026-01-01T00:00:00Z' });
    expect(loadInboxDismissed('tom')).toEqual({ 'cat/kitten#1': '2026-01-01T00:00:00Z' });
    expect(loadInboxDismissed('someone-else')).toEqual({});
    localStorage.setItem('gitkitten-inbox-dismissed:tom', '{"a":1,"b":"x"}');
    expect(loadInboxDismissed('tom')).toEqual({ b: 'x' });
  });
});
