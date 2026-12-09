import { useContext, useState, type FormEvent, type ReactNode } from 'react';
import { FileDiff, Pencil, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { ReactionCounts, Subject } from '../comments';
import type { GitHubRemote } from '../github';
import { ConversationContext } from '../hooks/useTalk';
import { useUnfold } from '../hooks/useFold';
import { errorMessage } from '../types';
import { withSuggestion } from '../suggestions';
import { DateText } from './DateText';
import { Markdown } from './Markdown';
import { Reactions } from './Reactions';
import { Spinner } from './Spinner';
import { SuggestField } from './SuggestField';
import { UserAvatar } from './UserAvatar';

/** What GitHub knows a comment by, and how its list follows a change to it. */
export interface CommentSource {
  subject: Subject;
  id: number;
  counts?: ReactionCounts;
  onEdited: (body: string) => void;
  /** Missing where GitHub does not allow it, as for review summaries. */
  onDeleted?: () => void;
}

/** A small form for a comment's text; stays open with the text when sending fails. */
export function CommentForm({
  label,
  initial = '',
  submitLabel,
  busyLabel,
  onSubmit,
  onCancel,
  extra,
  suggest,
}: {
  label: string;
  initial?: string;
  submitLabel: string;
  busyLabel: string;
  /** Resolves true once done. */
  onSubmit: (body: string) => Promise<boolean>;
  onCancel: () => void;
  /** Another thing to do with the text. */
  extra?: { label: string; tooltip?: string; run: (body: string) => void };
  /** The line commented on, offered as a starting point for a suggested change. */
  suggest?: string;
}) {
  const [body, setBody] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !body.trim()) return;
    setBusy(true);
    await onSubmit(body.trim());
    setBusy(false);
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
        {suggest !== undefined && (
          <button
            type="button"
            className="suggest-change"
            disabled={busy}
            data-tooltip="Suggest new text for this line, which the author can apply"
            onClick={() => setBody((text) => withSuggestion(text, suggest))}
          >
            <FileDiff size={12} /> Suggest a change
          </button>
        )}
        <button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        {extra && (
          <button
            type="button"
            disabled={busy || !body.trim()}
            data-tooltip={extra.tooltip}
            onClick={() => extra.run(body.trim())}
          >
            {extra.label}
          </button>
        )}
        <button className="primary" disabled={busy || !body.trim()}>
          {busy && <Spinner />}
          {busy ? busyLabel : submitLabel}
        </button>
      </div>
    </form>
  );
}

/**
 * A comment's text with its reactions, and buttons to edit or delete one's own.
 * The two are returned apart, as each kind of comment has its own heading.
 */
export function useCommentParts(
  author: string,
  body: string,
  remote: GitHubRemote,
  onError: (message: string) => void,
  source?: CommentSource,
): { tools: ReactNode; content: ReactNode } {
  const conversation = useContext(ConversationContext);
  const [mode, setMode] = useState<'read' | 'edit' | 'delete'>('read');
  const [busy, setBusy] = useState(false);
  const text = body && <Markdown text={body} remote={remote} onError={onError} />;
  if (!conversation || !source) return { tools: null, content: text };
  const { owner, repo } = remote;
  const own = conversation.viewer === author;

  async function save(next: string) {
    try {
      await api.githubComment(owner, repo, {
        action: 'edit',
        subject: source!.subject,
        id: source!.id,
        ...(source!.subject === 'review' ? { pull: conversation!.number } : {}),
        body: next,
      });
      source!.onEdited(next);
      setMode('read');
      return true;
    } catch (error) {
      onError(errorMessage(error));
      return false;
    }
  }
  async function remove() {
    setBusy(true);
    try {
      await api.githubComment(owner, repo, {
        action: 'delete',
        subject: source!.subject,
        id: source!.id,
      });
      source!.onDeleted?.();
    } catch (error) {
      onError(errorMessage(error));
      setBusy(false);
    }
  }

  return {
    tools: own && body && mode === 'read' && (
      <span className="comment-tools">
        <button
          aria-label="Edit comment"
          data-tooltip="Edit comment"
          onClick={() => setMode('edit')}
        >
          <Pencil size={11} />
        </button>
        {source.onDeleted && (
          <button
            aria-label="Delete comment"
            data-tooltip="Delete comment"
            onClick={() => setMode('delete')}
          >
            <Trash2 size={11} />
          </button>
        )}
      </span>
    ),
    content:
      mode === 'edit' ? (
        <CommentForm
          label="Edit comment"
          initial={body}
          submitLabel="Save"
          busyLabel="Saving…"
          onCancel={() => setMode('read')}
          onSubmit={save}
        />
      ) : (
        <>
          {text}
          {mode === 'delete' && (
            <div className="pr-confirm" role="group" aria-label="Confirm deletion">
              <p>Delete this comment on GitHub? This cannot be undone.</p>
              <div className="button-row">
                <button autoFocus disabled={busy} onClick={() => setMode('read')}>
                  Cancel
                </button>
                <button className="danger" disabled={busy} onClick={() => void remove()}>
                  {busy && <Spinner />}
                  {busy ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </div>
          )}
          {/* An approval without words has nothing to react to. */}
          {body && <Reactions subject={source.subject} id={source.id} counts={source.counts} />}
        </>
      ),
  };
}

/** One message in an issue's or pull request's conversation. */
export function Comment({
  author,
  avatarUrl,
  at,
  body,
  note,
  remote,
  onError,
  source,
  arrived,
}: {
  author: string;
  avatarUrl?: string | null;
  at: string;
  body: string;
  /** What the author did besides writing, such as approving. */
  note?: ReactNode;
  remote: GitHubRemote;
  onError: (message: string) => void;
  /** Without it, the comment is only shown. */
  source?: CommentSource;
  /** New to a conversation already on show, so it unfolds. */
  arrived?: boolean;
}) {
  const { tools, content } = useCommentParts(author, body, remote, onError, source);
  const ref = useUnfold<HTMLDivElement>(arrived);
  return (
    <div ref={ref} className={`issue-comment${body ? '' : ' event'}`}>
      <UserAvatar login={author} url={avatarUrl} />
      <div className="comment-box">
        <div className="comment-head">
          <span>
            <strong>{author}</strong> {note}· <DateText value={at} />
          </span>
          {tools}
        </div>
        {content}
      </div>
    </div>
  );
}
