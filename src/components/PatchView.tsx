import { Fragment, useMemo, useState, type FormEvent } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import { parseDiff, type DiffLine } from '../diff';
import type { CommentThread, GitHubRemote } from '../github';
import { DateText } from './DateText';
import { Markdown } from './Markdown';
import { Spinner } from './Spinner';
import { SuggestField } from './SuggestField';

/** Where a new comment goes: a diff line, or an existing thread. */
export type CommentTarget = { line: number; side: 'LEFT' | 'RIGHT' } | { replyTo: number };

interface Props {
  patch: string;
  remote: GitHubRemote;
  onError: (message: string) => void;
  /** Review threads for this file, keyed by `side:line` or `outdated`. */
  threads?: Map<string, CommentThread[]>;
  /** Post a comment; resolves true once posted. Without it, comments are read-only. */
  onComment?: (target: CommentTarget, body: string) => Promise<boolean>;
}

/** Removed lines are commented on the left (old) side, the rest on the right. */
const lineTarget = (line: DiffLine) =>
  line.kind === 'remove'
    ? line.oldLine && { line: line.oldLine, side: 'LEFT' as const }
    : line.kind === 'header'
      ? null
      : line.newLine && { line: line.newLine, side: 'RIGHT' as const };

const lineLabel = ({ line, side }: { line: number; side: 'LEFT' | 'RIGHT' }) =>
  side === 'LEFT' ? `Comment on old line ${line}` : `Comment on line ${line}`;

/** Compact rendering of a GitHub file patch (hunks only), with review comments. */
export function PatchView({ patch, remote, onError, threads, onComment }: Props) {
  const lines = useMemo(() => {
    const all = parseDiff(patch);
    // A lone @@ line adds nothing: the line numbers already say where the change is.
    const hunks = all.filter((line) => line.kind === 'header' && line.text.startsWith('@@ '));
    return hunks.length === 1 && all.length > 1 ? all.filter((line) => line !== hunks[0]) : all;
  }, [patch]);
  // The composer: on a line (`side:line`) or replying to a thread (`reply:id`).
  const [composing, setComposing] = useState<string | null>(null);
  const outdated = threads?.get('outdated') ?? [];
  return (
    <div className="patch-view">
      {lines.map((line, i) => {
        const target = lineTarget(line);
        const key = target ? `${target.side}:${target.line}` : null;
        const here = (key && threads?.get(key)) || [];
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
            {here.map((thread) => (
              <Thread
                key={thread.root.id}
                remote={remote}
                onError={onError}
                thread={thread}
                replying={composing === `reply:${thread.root.id}`}
                onReply={onComment && (() => setComposing(`reply:${thread.root.id}`))}
                onCancel={() => setComposing(null)}
                onSubmit={(body) => onComment!({ replyTo: thread.root.id }, body)}
              />
            ))}
            {target && onComment && composing === key && (
              <Composer
                label={lineLabel(target)}
                onCancel={() => setComposing(null)}
                onSubmit={async (body) => {
                  const posted = await onComment(target, body);
                  if (posted) setComposing(null);
                  return posted;
                }}
              />
            )}
          </Fragment>
        );
      })}
      {outdated.length > 0 && (
        <div className="patch-outdated">
          <small>Comments on lines that have since changed</small>
          {outdated.map((thread) => (
            <Thread key={thread.root.id} thread={thread} remote={remote} onError={onError} />
          ))}
        </div>
      )}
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
}: {
  thread: CommentThread;
  remote: GitHubRemote;
  onError: (message: string) => void;
  replying?: boolean;
  onReply?: () => void;
  onCancel?: () => void;
  onSubmit?: (body: string) => Promise<boolean>;
}) {
  return (
    <div className="patch-thread" role="group" aria-label={`Comments by ${thread.root.user.login}`}>
      {[thread.root, ...thread.replies].map((comment) => (
        <div className="patch-comment" key={comment.id}>
          <strong>{comment.user.login}</strong>
          <small>
            <DateText value={comment.created_at} />
          </small>
          <Markdown text={comment.body} remote={remote} onError={onError} />
        </div>
      ))}
      {replying && onSubmit ? (
        <Composer
          label="Reply"
          onCancel={() => onCancel?.()}
          onSubmit={async (body) => {
            const posted = await onSubmit(body);
            if (posted) onCancel?.();
            return posted;
          }}
        />
      ) : (
        onReply && (
          <button className="patch-reply" onClick={onReply}>
            Reply…
          </button>
        )
      )}
    </div>
  );
}

function Composer({
  label,
  onSubmit,
  onCancel,
}: {
  label: string;
  onSubmit: (body: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const posted = await onSubmit(body.trim());
    setBusy(false);
    if (posted) setBody('');
  }
  return (
    <form className="patch-composer" onSubmit={(event) => void submit(event)}>
      <SuggestField
        autoFocus
        rows={3}
        aria-label={label}
        placeholder="Leave a comment"
        value={body}
        disabled={busy}
        onValue={setBody}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
      />
      <div className="button-row">
        <button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" disabled={busy || !body.trim()}>
          {busy && <Spinner />}
          {busy ? 'Posting…' : 'Comment'}
        </button>
      </div>
    </form>
  );
}
