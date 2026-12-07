import { afterEach, expect, it, vi } from 'vitest';
import {
  closeIssue,
  emptyDraft,
  loadDrafts,
  loadMessage,
  restoreMessage,
  saveDrafts,
} from './commitDraft';

it('restores a message only into an empty draft', () => {
  const restored = restoreMessage(emptyDraft, 'Open gates\n\nAll of them.\n');
  expect(restored).toMatchObject({ summary: 'Open gates', description: 'All of them.' });
  expect(restoreMessage(restored, 'Other')).toBe(restored);
  expect(loadMessage(restored, 'Other')).toMatchObject({ summary: 'Other', description: '' });
});
it('adds each closing line once, below the description', () => {
  const draft = { ...emptyDraft, summary: 'Fix', description: 'Why.\n' };
  const closed = closeIssue(draft, 12);
  expect(closed).toMatchObject({ summary: 'Fix', description: 'Why.\n\nCloses #12' });
  expect(closeIssue(closed, 12)).toBe(closed);
  expect(closeIssue(closed, 1).description).toContain('Closes #1');
  expect(closeIssue(emptyDraft, 3).description).toBe('Closes #3');
});

afterEach(() => vi.unstubAllGlobals());
it('keeps written drafts for the next start, ignoring malformed storage', () => {
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  const draft = { ...emptyDraft, summary: 'Half a thought' };
  saveDrafts({ '/a': draft, '/b': { ...emptyDraft, showCoAuthors: true } });
  expect(loadDrafts()).toEqual({ '/a': draft });
  saveDrafts({});
  expect(stored.size).toBe(0);
  stored.set('gitkitten.drafts', '{"/a":{"summary":3},"/b":null}');
  expect(loadDrafts()).toEqual({ '/a': emptyDraft, '/b': emptyDraft });
  stored.set('gitkitten.drafts', 'nonsense');
  expect(loadDrafts()).toEqual({});
});
