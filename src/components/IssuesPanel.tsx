import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CircleCheck,
  CircleDot,
  CirclePlus,
  CircleSlash,
  ExternalLink,
  GitBranchPlus,
  GitCommitHorizontal,
  MessageSquare,
  Pencil,
} from 'lucide-react';
import { useGrowth } from '../hooks/useFold';
import { useNewKeys } from '../hooks/useNewKeys';
import { api } from '../api';
import { avatarsOf, type GitHubRemote } from '../github';
import {
  assigneeNames,
  labelColors,
  labelNames,
  onlyIssues,
  type Issue,
  type IssueAction,
  type IssueComment,
} from '../issues';
import { errorMessage, type Template } from '../types';
import { useTemplates } from '../hooks/useTemplates';
import { TemplatePicker } from './TemplatePicker';
import { ChoicePicker } from './ChoicePicker';
import { Comment } from './Comment';
import { DateText } from './DateText';
import { ItemCard } from './ItemCard';
import { LabelChips } from './LabelChips';
import { SuggestField } from './SuggestField';
import { loadPages } from '../paging';
import { Markdown } from './Markdown';
import { Pagination } from './Pagination';
import { ToggleList } from './ToggleList';
import { useRepositoryNames } from '../hooks/useRepositoryNames';
import { ConversationContext, useTalk } from '../hooks/useTalk';
import { EditForm } from './PullRequestDetail';
import { Reactions } from './Reactions';
import { Spinner } from './Spinner';
import { useToast } from './Toasts';

interface Props {
  remote: GitHubRemote;
  /** The repository's folder, whose issue templates the new issue form offers. */
  path?: string;
  /** An issue to show; a new object asks for it again. */
  focus?: { number: number } | null;
  /** Signed-in GitHub login, whose comments can be changed. */
  viewer: string | null;
  /** Changes when the panel's refresh button is used. */
  generation: number;
  onLoading: (loading: boolean) => void;
  onError: (message: string) => void;
  onSettings: () => void;
  /** Start a local branch for an issue; absent while no branch can be made. */
  onBranch?: (issue: Issue) => void;
  /** Put `Closes #12` in the message of the next commit. */
  onCloseWithCommit?: (issue: Issue) => void;
}

const author = (item: { user: { login: string } | null }) => item.user?.login ?? 'ghost';

export function IssuesPanel({
  remote,
  path,
  focus,
  viewer,
  generation,
  onLoading,
  onError,
  onSettings,
  onBranch,
  onCloseWithCommit,
}: Props) {
  const [filter, setFilter] = useState<'issues' | 'issues_closed'>('issues');
  const [page, setPage] = useState(1);
  // What is typed, and what is searched for once typing pauses.
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [label, setLabel] = useState('');
  const [assignee, setAssignee] = useState('');
  const labels = useRepositoryNames('labels', remote, onError);
  const people = useRepositoryNames('assignees', remote, onError);
  const filtering = !!(search || label || assignee);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => onLoading(loading), [loading, onLoading]);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const { owner, repo } = remote;
  const templates = useTemplates(path).issue;
  // An issue asked for from elsewhere, such as the inbox: shown open at the top.
  useEffect(() => {
    if (!focus) return;
    let current = true;
    setSelected(focus.number);
    void api
      .github<Issue>('issue', 1, owner, repo, focus.number)
      .then((issue) => {
        if (!current || issue.pull_request) return;
        setIssues((list) => [issue, ...list.filter((item) => item.number !== issue.number)]);
      })
      .catch((error) => current && onError(errorMessage(error)));
    return () => {
      current = false;
    };
    // Only a new request opens it again.
  }, [focus]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void (
      filtering
        ? api
            .githubSearchIssues(
              owner,
              repo,
              { text: search, label, assignee, closed: filter === 'issues_closed' },
              page,
            )
            .then((found) => found.items)
        : api.github<Issue[]>(filter, page, owner, repo)
    )
      .then((result) => {
        if (!current) return;
        // A full page can be all pull requests, so count before leaving them out.
        setMore(result.length >= 50);
        setIssues(onlyIssues(result));
      })
      .catch((error) => {
        if (!current) return;
        setIssues([]);
        setMore(false);
        setError(errorMessage(error));
      })
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [owner, repo, filter, search, label, assignee, page, generation]);
  useEffect(() => {
    if (text.trim() === search) return;
    const timer = setTimeout(() => {
      setSearch(text.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [text, search]);
  function clearFilters() {
    setText('');
    setSearch('');
    setLabel('');
    setAssignee('');
    setPage(1);
  }

  return (
    <>
      <div className="pr-toolbar issue-toolbar">
        <ChoicePicker
          label="Show issues"
          value={filter}
          choices={[
            { value: 'issues', label: 'Open' },
            { value: 'issues_closed', label: 'Closed' },
          ]}
          onChange={(value) => {
            setFilter(value as typeof filter);
            setPage(1);
            setSelected(null);
            setIssues([]);
          }}
        />
        {!creating && (
          <button className="primary" onClick={() => setCreating(true)}>
            <CirclePlus size={14} /> New issue
          </button>
        )}
      </div>
      <div className="issue-filters" role="search" aria-label="Filter issues">
        <input
          type="search"
          aria-label="Search issues"
          placeholder="Search issues"
          maxLength={200}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div onFocus={labels.load} onPointerEnter={labels.load}>
          <ChoicePicker
            label="Label"
            value={label}
            choices={[
              { value: '', label: 'Any label' },
              ...(labels.names ?? []).map((name) => ({ value: name, label: name })),
            ]}
            onChange={(value) => {
              setLabel(value);
              setPage(1);
            }}
          />
        </div>
        <div onFocus={people.load} onPointerEnter={people.load}>
          <ChoicePicker
            label="Assignee"
            value={assignee}
            choices={[
              { value: '', label: 'Anyone' },
              { value: '@me', label: 'Assigned to me' },
              ...(people.names ?? []).map((name) => ({ value: name, label: name })),
            ]}
            onChange={(value) => {
              setAssignee(value);
              setPage(1);
            }}
          />
        </div>
      </div>
      {creating && (
        <IssueCreate
          remote={remote}
          templates={templates}
          onCancel={() => setCreating(false)}
          onCreated={(issue) => {
            setCreating(false);
            setSelected(issue.number);
            // GitHub's list can lag behind, so show the new issue straight away.
            if (filter === 'issues' && page === 1 && !filtering)
              setIssues((list) => [issue, ...list]);
            else {
              setFilter('issues');
              clearFilters();
            }
          }}
        />
      )}
      {error && (
        <div className="notice error" role="alert">
          <p>{error}</p>
          <button onClick={onSettings}>GitHub settings</button>
        </div>
      )}
      {loading && !issues.length && <p className="subtle-empty loading-message">Loading issues…</p>}
      {issues.map((issue) => {
        const open = selected === issue.number;
        return (
          <ItemCard
            key={issue.number}
            icon={
              issue.state === 'open' ? (
                <CircleDot size={15} className="state-icon open" aria-hidden="true" />
              ) : issue.state_reason === 'not_planned' ? (
                <CircleSlash size={15} className="state-icon draft" aria-hidden="true" />
              ) : (
                <CircleCheck size={15} className="state-icon merged" aria-hidden="true" />
              )
            }
            title={issue.title}
            open={open}
            onToggle={() => setSelected(open ? null : issue.number)}
            meta={
              <>
                #{issue.number} · {author(issue)} · <DateText value={issue.updated_at} />
              </>
            }
            aside={
              issue.comments > 0 && (
                <span
                  className="issue-comments"
                  aria-label={`${issue.comments} ${issue.comments === 1 ? 'comment' : 'comments'}`}
                >
                  <MessageSquare size={11} aria-hidden="true" /> {issue.comments}
                </span>
              )
            }
            labels={
              // An open issue shows them below, where they can be changed.
              !open &&
              labelNames(issue).length > 0 && (
                <LabelChips names={labelNames(issue)} colors={labelColors(issue)} title="Labels" />
              )
            }
          >
            <IssueDetail
              remote={remote}
              viewer={viewer}
              issue={issue}
              generation={generation}
              labels={labels}
              people={people}
              onError={onError}
              onBranch={onBranch}
              onCloseWithCommit={onCloseWithCommit}
              onChanged={(next) =>
                setIssues((list) => list.map((item) => (item.number === next.number ? next : item)))
              }
            />
          </ItemCard>
        );
      })}
      {!loading && !error && !issues.length && (
        <p className="subtle-empty">
          {filtering
            ? 'No issues match.'
            : more
              ? 'This page has only pull requests. Issues continue on the next page.'
              : filter === 'issues'
                ? 'No open issues.'
                : 'No closed issues.'}
        </p>
      )}
      <Pagination page={page} more={more} loading={loading} onPage={setPage} />
    </>
  );
}

function IssueDetail({
  remote,
  viewer,
  issue,
  generation,
  labels,
  people,
  onError,
  onBranch,
  onCloseWithCommit,
  onChanged,
}: {
  remote: GitHubRemote;
  viewer: string | null;
  issue: Issue;
  generation: number;
  labels: ReturnType<typeof useRepositoryNames>;
  people: ReturnType<typeof useRepositoryNames>;
  onError: (message: string) => void;
  onBranch?: (issue: Issue) => void;
  onCloseWithCommit?: (issue: Issue) => void;
  onChanged: (issue: Issue) => void;
}) {
  const [comments, setComments] = useState<IssueComment[] | null>(null);
  // Comments posted while the issue is open unfold into it.
  const commentKeys = useMemo(
    () => comments?.map((comment) => String(comment.id)) ?? null,
    [comments],
  );
  const newComments = useNewKeys(commentKeys, String(issue.number));
  const [complete, setComplete] = useState(true);
  const [editing, setEditing] = useState(false);
  const { conversation } = useTalk(remote, issue.number, viewer, onError);
  const [commentError, setCommentError] = useState('');
  useGrowth(`${!!comments || !!commentError}`);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState<IssueAction['action'] | ''>('');
  const toast = useToast();
  const { owner, repo } = remote;
  const open = issue.state === 'open';
  useEffect(() => {
    let current = true;
    setCommentError('');
    conversation.reload(true);
    void loadPages((page) =>
      api.github<IssueComment[]>('issue_comments', page, owner, repo, issue.number),
    )
      .then((result) => {
        if (!current) return;
        setComments(result.items);
        setComplete(result.complete);
      })
      .catch((error) => current && setCommentError(errorMessage(error)));
    return () => {
      current = false;
    };
  }, [owner, repo, issue.number, generation]);

  async function send<T>(request: IssueAction, done: (result: T) => void, message: string) {
    setBusy(request.action);
    try {
      done(await api.githubIssue<T>(owner, repo, request));
      toast.success(message);
    } catch (error) {
      onError(errorMessage(error));
    } finally {
      setBusy('');
    }
  }
  async function quietly(run: () => Promise<Issue>) {
    try {
      onChanged(await run());
    } catch (error) {
      onError(errorMessage(error));
    }
  }
  // GitHub answers a label change with the issue's labels, the rest with the issue.
  const toggleLabel = (label: string, remove: boolean) =>
    quietly(async () => ({
      ...issue,
      labels: await api.githubIssue<Issue['labels']>(owner, repo, {
        action: 'label',
        number: issue.number,
        label,
        remove,
      }),
    }));
  const toggleAssignee = (login: string, remove: boolean) =>
    quietly(() =>
      api.githubIssue<Issue>(owner, repo, {
        action: 'assign',
        number: issue.number,
        login,
        remove,
      }),
    );
  const update = (request: IssueAction, message: string) =>
    void send<Issue>(request, onChanged, message);

  return (
    <ConversationContext.Provider value={conversation}>
      <div className="pr-detail" aria-label={`Issue #${issue.number}`}>
        <div className="pr-meta">
          <span className={`pr-state ${open ? 'open' : 'closed'}`}>
            {open ? 'Open' : issue.state_reason === 'not_planned' ? 'Not planned' : 'Closed'}
          </span>
          <button
            className="issue-edit"
            data-tooltip="Edit title and description"
            aria-label="Edit title and description"
            disabled={!!busy || editing}
            onClick={() => setEditing(true)}
          >
            <Pencil size={13} />
          </button>
        </div>
        {editing ? (
          <EditForm
            item={issue}
            label="Edit issue"
            busy={busy === 'edit'}
            onCancel={() => setEditing(false)}
            onSave={(title, body) =>
              void send<Issue>(
                { action: 'edit', number: issue.number, title, body },
                (next) => {
                  onChanged(next);
                  setEditing(false);
                },
                'Issue updated.',
              )
            }
          />
        ) : (
          <div className="pr-body">
            {issue.body ? (
              <Markdown text={issue.body} remote={remote} onError={onError} />
            ) : (
              <p>No description provided.</p>
            )}
            <Reactions
              subject="issue"
              id={issue.number}
              counts={issue.reactions}
              onCounts={(reactions) => onChanged({ ...issue, reactions })}
            />
          </div>
        )}
        <ToggleList
          title="Labels"
          empty="None"
          chosen={labelNames(issue)}
          colors={labelColors(issue)}
          choices={labels.names}
          disabled={!!busy}
          onOpen={labels.load}
          onToggle={toggleLabel}
        />
        <ToggleList
          title="Assignees"
          empty="No one"
          chosen={assigneeNames(issue)}
          choices={people.names}
          avatars={{ ...people.avatars, ...avatarsOf(issue.assignees) }}
          disabled={!!busy}
          onOpen={people.load}
          onToggle={toggleAssignee}
        />
        <div className="section-heading">
          Comments <b>{issue.comments}</b>
        </div>
        {commentError && <div className="notice error">{commentError}</div>}
        {!comments && !commentError && issue.comments > 0 && (
          <p className="subtle-empty loading-message">Loading comments…</p>
        )}
        {comments?.map((comment) => (
          <Comment
            key={comment.id}
            arrived={newComments.has(String(comment.id))}
            author={author(comment)}
            avatarUrl={comment.user?.avatar_url}
            at={comment.created_at}
            body={comment.body}
            remote={remote}
            onError={onError}
            source={{
              subject: 'issue_comment',
              id: comment.id,
              counts: comment.reactions,
              onEdited: (body) =>
                setComments(
                  (list) =>
                    list && list.map((item) => (item.id === comment.id ? { ...item, body } : item)),
                ),
              onDeleted: () => {
                setComments((list) => list && list.filter((item) => item.id !== comment.id));
                onChanged({ ...issue, comments: Math.max(0, issue.comments - 1) });
              },
            }}
          />
        ))}
        {comments && !complete && (
          <p className="subtle-empty">
            Showing the first {comments.length} comments. Open the issue on GitHub for the rest.
          </p>
        )}
        <div className="pr-section">
          <SuggestField
            aria-label="Issue comment"
            rows={3}
            placeholder="Leave a comment"
            value={body}
            disabled={!!busy}
            onValue={setBody}
          />
          <div className="button-row">
            <button
              className="tint-accent"
              disabled={!!busy || !body.trim()}
              onClick={() =>
                void send<IssueComment>(
                  { action: 'comment', number: issue.number, body: body.trim() },
                  (comment) => {
                    setBody('');
                    setComments((list) => [...(list ?? []), comment]);
                    onChanged({ ...issue, comments: issue.comments + 1 });
                  },
                  'Comment posted.',
                )
              }
            >
              {busy === 'comment' && <Spinner />}
              {busy === 'comment' ? 'Posting…' : 'Comment'}
            </button>
            {open ? (
              <>
                <button
                  className="tint-green"
                  disabled={!!busy}
                  onClick={() =>
                    update(
                      { action: 'close', number: issue.number, reason: 'completed' },
                      `Closed #${issue.number}.`,
                    )
                  }
                >
                  {busy === 'close' && <Spinner />}
                  {busy !== 'close' && <CircleCheck size={13} />}
                  Close issue
                </button>
                <button
                  className="tint-amber"
                  disabled={!!busy}
                  onClick={() =>
                    update(
                      { action: 'close', number: issue.number, reason: 'not_planned' },
                      `Closed #${issue.number} as not planned.`,
                    )
                  }
                >
                  Not planned
                </button>
              </>
            ) : (
              <button
                className="tint-green"
                disabled={!!busy}
                onClick={() =>
                  update({ action: 'reopen', number: issue.number }, `Reopened #${issue.number}.`)
                }
              >
                {busy === 'reopen' && <Spinner />}
                Reopen issue
              </button>
            )}
          </div>
        </div>
        <div className="button-row pr-actions">
          {open && onBranch && (
            <button className="tint-accent" onClick={() => onBranch(issue)}>
              <GitBranchPlus size={13} /> Create branch…
            </button>
          )}
          {open && onCloseWithCommit && (
            <button
              className="tint-green"
              data-tooltip={`Adds “Closes #${issue.number}” to your next commit message. GitHub closes the issue when that commit reaches the default branch.`}
              onClick={() => onCloseWithCommit(issue)}
            >
              <GitCommitHorizontal size={13} /> Close with commit
            </button>
          )}
          <button
            className="tint-accent"
            onClick={() =>
              void api.openUrl(issue.html_url).catch((error) => onError(errorMessage(error)))
            }
          >
            <ExternalLink size={13} /> Open on GitHub
          </button>
        </div>
      </div>
    </ConversationContext.Provider>
  );
}

function IssueCreate({
  remote,
  templates,
  onCreated,
  onCancel,
}: {
  remote: GitHubRemote;
  templates: Template[];
  onCreated: (issue: Issue) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [template, setTemplate] = useState('');
  function choose(next: Template | null) {
    // A template's title is a start, such as "[Bug] ", so it replaces only its own.
    const before = templates.find((item) => item.name === template)?.title ?? '';
    setTemplate(next?.name ?? '');
    setBody(next?.body.trimEnd() ?? '');
    setTitle((title) =>
      !title.trim() || title.trim() === before.trim() ? (next?.title ?? '') : title,
    );
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError('');
    try {
      onCreated(
        await api.githubIssue<Issue>(remote.owner, remote.repo, {
          action: 'create',
          title: title.trim(),
          body,
        }),
      );
    } catch (error) {
      setError(errorMessage(error));
      setBusy(false);
    }
  }

  return (
    <form
      className="github-card pr-form"
      aria-label="New issue"
      onSubmit={(event) => void submit(event)}
    >
      <strong>
        <CirclePlus size={15} /> New issue
      </strong>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      <TemplatePicker templates={templates} chosen={template} disabled={busy} onChoose={choose} />
      <label>
        Title
        <input
          ref={field}
          required
          maxLength={256}
          value={title}
          disabled={busy}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="What needs doing?"
        />
      </label>
      <label>
        Description
        <SuggestField
          rows={5}
          value={body}
          disabled={busy}
          onValue={setBody}
          placeholder="What happens, and what should happen instead"
        />
      </label>
      <div className="button-row">
        <button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" disabled={busy || !title.trim()}>
          {busy && <Spinner />}
          {busy ? 'Creating…' : 'Create issue'}
        </button>
      </div>
    </form>
  );
}
