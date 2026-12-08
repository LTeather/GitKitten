// Line comments waiting to be sent together with a review. They are kept on this
// device, so closing the pull request or the app does not lose them.
import type { GitHubRemote } from './github';
import { inSandbox } from './sandbox/flag';

export interface PendingComment {
  /** Only tells them apart here. */
  id: number;
  path: string;
  line: number;
  side: 'LEFT' | 'RIGHT';
  body: string;
}
export interface PendingReview {
  /** The head commit whose lines the comments are about. */
  sha: string;
  comments: PendingComment[];
}
export const emptyReview: PendingReview = { sha: '', comments: [] };
/** As many as one review is sent with. */
export const REVIEW_LIMIT = 100;

const KEY = 'gitkitten.reviews';
const LIMIT = 20;

export const reviewKey = (remote: GitHubRemote, number: number) =>
  `${remote.webUrl ?? `${remote.owner}/${remote.repo}`}#${number}`;

function validReview(value: unknown): PendingReview | null {
  const { sha, comments } = (value ?? {}) as Partial<PendingReview>;
  if (typeof sha !== 'string' || !Array.isArray(comments)) return null;
  const kept = comments
    .filter(
      (item) =>
        typeof item?.path === 'string' &&
        Number.isInteger(item.line) &&
        (item.side === 'LEFT' || item.side === 'RIGHT') &&
        typeof item.body === 'string',
    )
    .slice(0, REVIEW_LIMIT)
    .map(({ path, line, side, body }, id) => ({ id, path, line, side, body }));
  return kept.length ? { sha, comments: kept } : null;
}

function readAll(): Record<string, PendingReview> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).flatMap(([key, item]) => {
        const review = validReview(item);
        return review ? [[key, review]] : [];
      }),
    );
  } catch {
    return {};
  }
}

// The sandbox never stores anything, and without storage this still lasts the session.
let reviews: Record<string, PendingReview> | null = null;
const all = () => (reviews ??= inSandbox() ? {} : readAll());

export const loadReview = (key: string): PendingReview => all()[key] ?? emptyReview;

/** Keep a pull request's comments, or forget them when none are left. */
export function saveReview(key: string, review: PendingReview) {
  const others = Object.entries(all()).filter(([name]) => name !== key);
  // Most recently changed first, so the oldest drop off.
  reviews = Object.fromEntries(
    [...(review.comments.length ? [[key, review] as const] : []), ...others].slice(0, LIMIT),
  );
  store();
}
/** Signing out forgets what that account was writing. */
export function clearReviews() {
  reviews = {};
  store();
}
function store() {
  if (inSandbox()) return;
  try {
    if (Object.keys(all()).length) localStorage.setItem(KEY, JSON.stringify(reviews));
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage, comments last until the app is closed.
  }
}

export function addComment(
  review: PendingReview,
  sha: string,
  comment: Omit<PendingComment, 'id'>,
): PendingReview {
  const id = review.comments.reduce((max, item) => Math.max(max, item.id), -1) + 1;
  return { sha, comments: [...review.comments, { ...comment, id }] };
}
/** Change a comment's text, or remove it with null. */
export const changeComment = (
  review: PendingReview,
  id: number,
  body: string | null,
): PendingReview => ({
  ...review,
  comments: review.comments.flatMap((item) =>
    item.id !== id ? [item] : body === null ? [] : [{ ...item, body }],
  ),
});

/**
 * Whether a comment on this commit can join the review: one review is about one
 * commit, and takes a bounded number of comments.
 */
export const canAdd = (review: PendingReview, sha: string) =>
  !review.comments.length || (review.sha === sha && review.comments.length < REVIEW_LIMIT);
