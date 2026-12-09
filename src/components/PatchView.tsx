import { Fragment, useContext, useMemo, useState } from 'react';
import { CircleCheck, MessageSquarePlus, Pencil, Trash2 } from 'lucide-react';
import { parseDiff, type DiffLine } from '../diff';
import type { CommentThread, GitHubRemote, PullRequestComment } from '../github';
import { ConversationContext } from '../hooks/useTalk';
import type { PendingComment } from '../reviewDraft';
import { CommentForm, useCommentParts } from './Comment';
import { DateText } from './DateText';
import { Markdown, SuggestionContext, type SuggestionTarget } from './Markdown';
import { newLines, suggestionPatch } from '../suggestions';
import { Spinner } from './Spinner';

export type LineTarget = { line: number; side: 'LEFT' | 'RIGHT' };
/** Where a new comment goes: a diff line, or an existing thread. */
export type CommentTarget = LineTarget | { replyTo: number };

/** How the list of line comments follows changes to one of them. */
export interface CommentChanges {
  onEdited: (id: number, body: string) => void;
  onDeleted: (id: number) => void;
}
export interface PendingChanges {
  /** Change a pending comment's text, or remove it with null. */
  onPending: (id: number, body: string | null) => void;
}

interface Props extends CommentChanges, PendingChanges {
  patch: string;
  remote: GitHubRemote;
  onError: (message: string) => void;
  /** Review threads for this file, keyed by `side:line` or `outdated`. */
  threads?: Map<string, CommentThread[]>;
  /** Comments on this file waiting to be sent with the review. */
  pending: PendingComment[];
  /** Post a comment; resolves true once posted. Without it, comments are read-only. */
  onComment?: (target: CommentTarget, body: string) => Promise<boolean>;
  /** Keep a comment to send with the review. */
  onAddToReview?: (target: LineTarget, body: string) => void;
  /** The file's path, for applying suggested changes. */
  file?: string;
  /** Apply a suggestion's patch to the working file; only while its branch is checked out. */
  onApplyPatch?: (patch: string) => Promise<boolean>;
}

/** Removed lines are commented on the left (old) side, the rest on the right. */
const lineTarget = (line: DiffLine) =>
  line.kind === 'remove'
    ? line.oldLine && { line: line.oldLine, side: 'LEFT' as const }
    : line.kind === 'header'
      ? null
      : line.newLine && { line: line.newLine, side: 'RIGHT' as const };

const lineLabel = ({ line, side }: LineTarget) =>
  side === 'LEFT' ? `Comment on old line ${line}` : `Comment on line ${line}`;

/** Compact rendering of a GitHub file patch (hunks only), with review comments. */
export function PatchView({
  patch,
  remote,
  onError,
  threads,
  pending,
  onComment,
  onAddToReview,
  onPending,
  onEdited,
  onDeleted,
  file,
  onApplyPatch,
}: Props) {
  const shown = useMemo(() => newLines(patch), [patch]);
  /** What a suggestion on a line replaces, and how to apply it here. */
  const suggestionFor = (target: LineTarget | null): SuggestionTarget | null => {
    if (!target || target.side !== 'RIGHT') return null;
    const original = shown.get(target.line);
    if (original === undefined) return null;
    const apply =
      file && onApplyPatch
        ? async (replacement: string[]) => {
            const made = suggestionPatch(file, shown, target.line, replacement);
            if (!made)
              return onError(
                'This suggestion cannot be placed safely from the lines shown here. Apply it by hand.',
              );
            await onApplyPatch(made);
          }
        : undefined;
    return { original, apply };
  };
  const lines = useMemo(() => {
    const all = parseDiff(patch);
    // A lone @@ line adds nothing: the line numbers already say where the change is.
    const hunks = all.filter((line) => line.kind === 'header' && line.text.startsWith('@@ '));
    return hunks.length === 1 && all.length > 1 ? all.filter((line) => line !== hunks[0]) : all;
  }, [patch]);
  // The composer: on a line (`side:line`) or replying to a thread (`reply:id`).
  const [composing, setComposing] = useState<string | null>(null);
  const outdated = threads?.get('outdated') ?? [];
  const shared = { remote, onError, onEdited, onDeleted };
  return (
    <div className="patch-view">
      {lines.map((line, i) => {
        const target = lineTarget(line);
        const key = target ? `${target.side}:${target.line}` : null;
        const here = (key && threads?.get(key)) || [];
        const suggestion = suggestionFor(target || null);
        return (
          <Fragment key={i}>
            <div className={`diff-line ${line.kind}`}>
              <span className="line-number">{line.oldLine}</span>
              <span className="line-number">{line.newLine}</span>
              <code>{line.text}</code>
              {onComment && target && (
                <button
                  className="patch-comment-add"
                  aria-label={lineLabel(target)}
                  data-tooltip="Comment on this line"
                  onClick={() => setComposing(key)}
                >
                  <MessageSquarePlus size={12} />
                </button>
              )}
            </div>
            <SuggestionContext.Provider value={suggestion}>
              {here.map((thread) => (
                <Thread
                  key={thread.root.id}
                  {...shared}
                  thread={thread}
                  suggest={suggestion?.original}
                  replying={composing === `reply:${thread.root.id}`}
                  onReply={onComment && (() => setComposing(`reply:${thread.root.id}`))}
                  onCancel={() => setComposing(null)}
                  onSubmit={(body) => onComment!({ replyTo: thread.root.id }, body)}
                />
              ))}
              {target &&
                pending
                  .filter((item) => item.line === target.line && item.side === target.side)
                  .map((item) => (
                    <Pending
                      key={item.id}
                      comment={item}
                      remote={remote}
                      onError={onError}
                      onPending={onPending}
                    />
                  ))}
            </SuggestionContext.Provider>
            {target && onComment && composing === key && (
              <CommentForm
                label={lineLabel(target)}
                suggest={suggestion?.original}
                submitLabel="Comment"
                busyLabel="Posting…"
                onCancel={() => setComposing(null)}
                onSubmit={async (body) => {
                  const posted = await onComment(target, body);
                  if (posted) setComposing(null);
                  return posted;
                }}
                extra={
                  onAddToReview && {
                    label: 'Add to review',
                    tooltip: 'Sent together with your review, not now',
                    run: (body) => {
                      onAddToReview(target, body);
                      setComposing(null);
                    },
                  }
                }
              />
            )}
          </Fragment>
        );
      })}
      {outdated.length > 0 && (
        <div className="patch-outdated">
          <small>Comments on lines that have since changed</small>
          {outdated.map((thread) => (
            <Thread key={thread.root.id} thread={thread} {...shared} />
          ))}
        </div>
      )}
    </div>
  );
}

/** A comment that only exists here until the review is sent. */
export function Pending({
  comment,
  place,
  remote,
  onError,
  onPending,
}: PendingChanges & {
  comment: PendingComment;
  /** Where it goes, when it is shown away from its line. */
  place?: string;
  remote: GitHubRemote;
  onError: (message: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="patch-thread pending" role="group" aria-label="Pending comment">
      <div className="patch-comment">
        <div className="patch-comment-head">
          <span className="pr-state draft">Pending</span>
          {place && <code data-tooltip={place}>{place}</code>}
          {!editing && (
            <span className="comment-tools">
              <button
                aria-label="Edit pending comment"
                data-tooltip="Edit"
                onClick={() => setEditing(true)}
              >
                <Pencil size={11} />
              </button>
              <button
                aria-label="Remove pending comment"
                data-tooltip="Remove from review"
                onClick={() => onPending(comment.id, null)}
              >
                <Trash2 size={11} />
              </button>
            </span>
          )}
        </div>
        {editing ? (
          <CommentForm
            label="Edit pending comment"
            initial={comment.body}
            submitLabel="Save"
            busyLabel="Saving…"
            onCancel={() => setEditing(false)}
            onSubmit={async (body) => {
              onPending(comment.id, body);
              setEditing(false);
              return true;
            }}
          />
        ) : (
          <Markdown text={comment.body} remote={remote} onError={onError} />
        )}
      </div>
    </div>
  );
}

function LineComment({
  comment,
  remote,
  onError,
  onEdited,
  onDeleted,
}: CommentChanges & {
  comment: PullRequestComment;
  remote: GitHubRemote;
  onError: (message: string) => void;
}) {
  const { login } = comment.user;
  const { tools, content } = useCommentParts(login, comment.body, remote, onError, {
    subject: 'pull_comment',
    id: comment.id,
    counts: comment.reactions,
    onEdited: (body) => onEdited(comment.id, body),
    onDeleted: () => onDeleted(comment.id),
  });
  return (
    <div className="patch-comment">
      <div className="patch-comment-head">
        <strong>{login}</strong>
        <small>
          <DateText value={comment.created_at} />
        </small>
        {tools}
      </div>
      {content}
    </div>
  );
}

function Thread({
  thread,
  remote,
  onError,
  replying,
  onReply,
  onCancel,
  onSubmit,
  onEdited,
  onDeleted,
  suggest,
}: CommentChanges & {
  thread: CommentThread;
  remote: GitHubRemote;
  onError: (message: string) => void;
  replying?: boolean;
  onReply?: () => void;
  onCancel?: () => void;
  onSubmit?: (body: string) => Promise<boolean>;
  /** The line commented on, to start a suggested change from. */
  suggest?: string;
}) {
  const conversation = useContext(ConversationContext);
  const comments = [thread.root, ...thread.replies];
  const state = conversation?.threadOf(thread.root.id);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const folded = !!state?.resolved && !shown && !replying;
  return (
    <div
      className={`patch-thread${state?.resolved ? ' resolved' : ''}`}
      role="group"
      aria-label={`Comments by ${thread.root.user.login}`}
    >
      {state?.resolved && (
        <button className="patch-resolved" aria-expanded={!folded} onClick={() => setShown(folded)}>
          <CircleCheck size={12} aria-hidden="true" />
          Resolved{state.resolvedBy ? ` by ${state.resolvedBy}` : ''} · {comments.length}{' '}
          {comments.length === 1 ? 'comment' : 'comments'}
        </button>
      )}
      {!folded &&
        comments.map((comment) => (
          <LineComment
            key={comment.id}
            comment={comment}
            remote={remote}
            onError={onError}
            onEdited={onEdited}
            onDeleted={onDeleted}
          />
        ))}
      {replying && onSubmit ? (
        <CommentForm
          label="Reply"
          suggest={suggest}
          submitLabel="Comment"
          busyLabel="Posting…"
          onCancel={() => onCancel?.()}
          onSubmit={async (body) => {
            const posted = await onSubmit(body);
            if (posted) onCancel?.();
            return posted;
          }}
        />
      ) : (
        !folded &&
        (onReply || state?.canChange) && (
          <div className="patch-thread-actions">
            {onReply && (
              <button className="patch-reply" onClick={onReply}>
                Reply…
              </button>
            )}
            {state?.canChange && (
              <button
                className="patch-reply"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  setShown(false);
                  void conversation!.resolve(state).finally(() => setBusy(false));
                }}
              >
                {busy && <Spinner size={11} />}
                {state.resolved ? 'Unresolve' : 'Resolve'}
              </button>
            )}
          </div>
        )
      )}
    </div>
  );
}
