import { describe, expect, it } from 'vitest';
import { inboxCount, inboxRows, seenState, unseenCount, type Inbox, type InboxItem } from './inbox';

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
