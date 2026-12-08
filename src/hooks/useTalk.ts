import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import {
  react,
  threadsByComment,
  type Reaction,
  type ReactionCounts,
  type ReactionState,
  type ReviewThread,
  type Subject,
  type Talk,
} from '../comments';
import type { GitHubRemote } from '../github';
import { errorMessage } from '../types';

export interface Conversation {
  remote: GitHubRemote;
  number: number;
  viewer: string | null;
  onError: (message: string) => void;
  reactionsOf: (subject: Subject, id: number, counts?: ReactionCounts) => ReactionState;
  /** Add or take back a reaction; resolves to the new counts, or null when it failed. */
  toggle: (
    subject: Subject,
    id: number,
    content: Reaction,
    counts?: ReactionCounts,
  ) => Promise<ReactionCounts | null>;
  /** The review thread a line comment belongs to, once loaded. */
  threadOf: (comment: number) => ReviewThread | undefined;
  resolve: (thread: ReviewThread) => Promise<void>;
  /** Read it again, as after starting a thread; `fresh` when the comments are read again too. */
  reload: (fresh?: boolean) => void;
}
/** The issue or pull request whose comments are shown. */
export const ConversationContext = createContext<Conversation | null>(null);

const keyOf = (subject: Subject, id: number) => `${subject}:${id}`;

/**
 * What comments need beyond their text: the account's own reactions and review
 * threads. Both are extra, so comments still show when they cannot be loaded.
 */
export function useTalk(
  remote: GitHubRemote,
  number: number,
  viewer: string | null,
  onError: (message: string) => void,
) {
  const [mine, setMine] = useState<Map<string, Talk['reactions'][number]>>(new Map());
  const [threads, setThreads] = useState<ReviewThread[]>([]);
  const [failed, setFailed] = useState(false);
  // Reactions changed here, until the comments are read again.
  const [changed, setChanged] = useState<Map<string, ReactionState>>(new Map());
  const changedNow = useRef(changed);
  changedNow.current = changed;
  const request = useRef(0);
  const { owner, repo } = remote;

  const reload = useCallback(
    (fresh = false) => {
      const current = ++request.current;
      const before = changedNow.current;
      void api
        .githubTalk(owner, repo, number)
        .then((talk) => {
          if (current !== request.current) return;
          setMine(new Map(talk.reactions.map((item) => [keyOf(item.subject, item.id), item])));
          setThreads(talk.threads);
          // Those changed while this was on its way are newer than the answer.
          if (fresh)
            setChanged(
              (map) => new Map([...map].filter(([key, state]) => before.get(key) !== state)),
            );
          setFailed(false);
        })
        .catch(() => current === request.current && setFailed(true));
    },
    [owner, repo, number],
  );
  useEffect(
    () => () => {
      request.current++;
    },
    [owner, repo, number],
  );

  const byComment = useMemo(() => threadsByComment(threads), [threads]);
  const reactionsOf: Conversation['reactionsOf'] = (subject, id, counts) => {
    const known = mine.get(keyOf(subject, id));
    return (
      changed.get(keyOf(subject, id)) ?? {
        counts: counts ?? known?.counts ?? {},
        mine: known?.contents ?? [],
      }
    );
  };

  const conversation: Conversation = {
    remote,
    number,
    viewer,
    onError,
    reactionsOf,
    reload,
    threadOf: (comment) => byComment.get(comment),
    async toggle(subject, id, content, counts) {
      const before = reactionsOf(subject, id, counts);
      const after = react(before, content);
      try {
        await api.githubComment(owner, repo, {
          action: 'react',
          subject,
          id,
          ...(subject === 'review' ? { pull: number } : {}),
          content,
          remove: before.mine.includes(content),
        });
        setChanged((map) => new Map(map).set(keyOf(subject, id), after));
        return after.counts;
      } catch (error) {
        onError(errorMessage(error));
        return null;
      }
    },
    async resolve(thread) {
      try {
        const next = await api.githubComment<ReviewThread>(owner, repo, {
          action: 'resolve',
          thread: thread.id,
          resolved: !thread.resolved,
        });
        setThreads((list) =>
          list.map((item) => (item.id === thread.id ? { ...next, comments: item.comments } : item)),
        );
        // An answer still on its way was read before this change.
        reload();
      } catch (error) {
        onError(errorMessage(error));
      }
    },
  };
  return { conversation, threads, failed };
}
