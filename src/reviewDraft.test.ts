import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const KEY = 'gitkitten.reviews';
let stored: Map<string, string>;
beforeEach(() => {
  stored = new Map();
  vi.resetModules();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());
/** A new start of the app, which reads storage again. */
const start = async () => {
  vi.resetModules();
  return import('./reviewDraft');
};
const comment = { path: 'a.ts', line: 3, side: 'RIGHT' as const, body: 'Why?' };

it('adds, changes and removes pending comments', async () => {
  const { addComment, changeComment, emptyReview } = await start();
  let review = addComment(addComment(emptyReview, 'abc', comment), 'abc', comment);
  expect(review.comments.map((item) => item.id)).toEqual([0, 1]);
  review = changeComment(changeComment(review, 0, null), 1, 'Because');
  expect(review).toEqual({ sha: 'abc', comments: [{ ...comment, id: 1, body: 'Because' }] });
});
it('only adds to a review of the same commit, up to the limit', async () => {
  const { addComment, canAdd, emptyReview, REVIEW_LIMIT } = await start();
  let review = addComment(emptyReview, 'abc', comment);
  expect([canAdd(emptyReview, 'x'), canAdd(review, 'abc'), canAdd(review, 'x')]).toEqual([
    true,
    true,
    false,
  ]);
  while (review.comments.length < REVIEW_LIMIT) review = addComment(review, 'abc', comment);
  expect(canAdd(review, 'abc')).toBe(false);
});
it('keeps reviews for the next start and forgets them on sign-out', async () => {
  let drafts = await start();
  const review = drafts.addComment(drafts.emptyReview, 'abc', comment);
  drafts.saveReview('cat/kitten#1', review);
  drafts = await start();
  expect(drafts.loadReview('cat/kitten#1')).toEqual(review);
  expect(drafts.loadReview('cat/kitten#2')).toEqual(drafts.emptyReview);
  drafts.clearReviews();
  expect(stored.size).toBe(0);
  expect(drafts.loadReview('cat/kitten#1')).toEqual(drafts.emptyReview);
});
it('drops the oldest reviews and ignores malformed storage', async () => {
  const drafts = await start();
  for (let i = 0; i < 25; i++)
    drafts.saveReview(`r#${i}`, drafts.addComment(drafts.emptyReview, 'abc', comment));
  expect(Object.keys(JSON.parse(stored.get(KEY)!))).toHaveLength(20);
  expect(drafts.loadReview('r#4').comments).toEqual([]);
  stored.set(
    KEY,
    JSON.stringify({
      a: null,
      b: { sha: 1 },
      c: { sha: 'x', comments: [{ ...comment, line: '3' }, comment] },
    }),
  );
  const next = await start();
  expect(next.loadReview('b')).toEqual(next.emptyReview);
  expect(next.loadReview('c').comments).toEqual([{ ...comment, id: 0 }]);
  stored.set(KEY, 'not json');
  expect((await start()).loadReview('c').comments).toEqual([]);
});
it('stores nothing in the sandbox', async () => {
  vi.stubGlobal('__GITKITTEN_SANDBOX__', true);
  const drafts = await start();
  drafts.saveReview('a', drafts.addComment(drafts.emptyReview, 'abc', comment));
  expect(drafts.loadReview('a').comments).toHaveLength(1);
  expect(stored.size).toBe(0);
});
