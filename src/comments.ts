// Changing comments, reactions and review threads: GitHub's shapes and the writes sent.

/** What a reaction or change is about; `issue` is an issue's or pull request's description. */
export type Subject = 'issue' | 'issue_comment' | 'pull_comment' | 'review';

export const reactions = [
  { content: '+1', emoji: '👍', label: 'Thumbs up' },
  { content: '-1', emoji: '👎', label: 'Thumbs down' },
  { content: 'laugh', emoji: '😄', label: 'Laugh' },
  { content: 'hooray', emoji: '🎉', label: 'Hooray' },
  { content: 'confused', emoji: '😕', label: 'Confused' },
  { content: 'heart', emoji: '❤️', label: 'Heart' },
  { content: 'rocket', emoji: '🚀', label: 'Rocket' },
  { content: 'eyes', emoji: '👀', label: 'Eyes' },
] as const;
export type Reaction = (typeof reactions)[number]['content'];
/** How many people reacted with each; GitHub sends this with comments and issues. */
export type ReactionCounts = Partial<Record<Reaction, number>>;

export type CommentAction =
  | { action: 'edit'; subject: Subject; id: number; pull?: number; body: string }
  | { action: 'delete'; subject: Subject; id: number }
  | {
      action: 'react';
      subject: Subject;
      id: number;
      /** The pull request of a review summary. */
      pull?: number;
      content: Reaction;
      remove: boolean;
    }
  | { action: 'resolve'; thread: string; resolved: boolean };

export interface ReviewThread {
  id: string;
  /** IDs of its comments. */
  comments: number[];
  resolved: boolean;
  resolvedBy: string | null;
  /** Whether the account may resolve it, or open it again. */
  canChange: boolean;
}
/** The account's own reactions in a conversation, and its review threads. */
export interface Talk {
  reactions: {
    subject: Subject;
    id: number;
    contents: Reaction[];
    /** Only for reviews, which GitHub lists without them. */
    counts?: ReactionCounts;
  }[];
  threads: ReviewThread[];
}

export interface ReactionState {
  counts: ReactionCounts;
  mine: Reaction[];
}
/** The reactions after adding or removing one's own. */
export function react({ counts, mine }: ReactionState, content: Reaction): ReactionState {
  const remove = mine.includes(content);
  return {
    counts: { ...counts, [content]: Math.max(0, (counts[content] ?? 0) + (remove ? -1 : 1)) },
    mine: remove ? mine.filter((item) => item !== content) : [...mine, content],
  };
}

/** Threads by the comments in them. */
export const threadsByComment = (threads: ReviewThread[]) =>
  new Map(threads.flatMap((thread) => thread.comments.map((id) => [id, thread] as const)));
