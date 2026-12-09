import { ChoicePicker } from './ChoicePicker';
import { useToast } from './Toasts';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Check as Tick,
  ChevronRight,
  CircleCheck,
  CircleX,
  ExternalLink,
  FileDiff,
  GitBranch,
  GitMerge,
  GitPullRequestClosed,
  GitPullRequestDraft,
  MessageSquare,
  Pencil,
  RefreshCw,
} from 'lucide-react';
import { useChanged } from '../hooks/useChanged';
import { useNewKeys } from '../hooks/useNewKeys';
import { useGrowth } from '../hooks/useFold';
import { api } from '../api';
import {
  canAutoMerge,
  checksSummary,
  commentThreads,
  conversation,
  type Check,
  mergeBlocker,
  mergeLabel,
  mergeMethods,
  pullState,
  reviewNotes,
  reviewStates,
  type GitHubRemote,
  type GitHubRepository,
  type MergeMethod,
  type PullRequest,
  type PullRequestComment,
  type PullRequestFile,
  type PullRequestReview,
  type ReviewEvent,
  type ViewedFiles,
  branchPlaces,
  avatarsOf,
} from '../github';
import type { ReactionCounts } from '../comments';
import { ConversationContext, useTalk } from '../hooks/useTalk';
import type { Issue, IssueComment } from '../issues';
import { loadPages, PAGE_SIZE } from '../paging';
import {
  addComment,
  canAdd,
  changeComment,
  loadReview,
  reviewKey,
  saveReview,
  type PendingReview,
} from '../reviewDraft';
import { errorMessage } from '../types';
import { CheckList } from './CheckList';
import { Comment } from './Comment';
import { Reactions } from './Reactions';
import { PatchView, Pending, type CommentTarget } from './PatchView';
import { FileIcon } from './FileIcon';
import { RefreshIcon, Spinner } from './Spinner';
import { SuggestField } from './SuggestField';
import { Markdown } from './Markdown';
import { ToggleList } from './ToggleList';
import { useBrief } from '../hooks/useBrief';
import { useRepositoryNames } from '../hooks/useRepositoryNames';

/** Catching the local repository up with a merged pull request. */
export interface FinishPull {
  /** The branch that is checked out. */
  current?: string;
  /** Full refs of the branches it no longer needs. */
  branches: (pr: PullRequest) => string[];
  /** Why that cannot happen now. */
  blocker: (pr: PullRequest) => string | false;
  run: (pr: PullRequest, remove: string[]) => Promise<boolean>;
}

interface Props {
  remote: GitHubRemote;
  repository: GitHubRepository | null;
  number: number;
  viewer: string | null;
  checkingOut: boolean;
  onCheckout: () => void;
  onChanged: () => void;
  /** It was merged here, and is about to leave the list of open ones. */
  onMerged: (pr: PullRequest) => void;
  finish?: FinishPull;
  onError: (message: string) => void;
  /** The branch checked out here, to apply suggested changes when it is this one's. */
  localBranch?: string | null;
  onApplyPatch?: (patch: string) => Promise<boolean>;
}

function checkLabel(checks: Check[]) {
  const count = (state: Check['state']) => checks.filter((check) => check.state === state).length;
  const failed = count('failure');
  const pending = count('pending');
  if (failed) return `${failed} failing`;
  if (pending) return `${pending} in progress`;
  return 'All checks passed';
}

const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? '' : 's'}`;
const reviewIcons = { APPROVE: Tick, COMMENT: MessageSquare, REQUEST_CHANGES: FileDiff };
const reviewTints = {
  APPROVE: 'tint-green',
  COMMENT: 'tint-accent',
  REQUEST_CHANGES: 'tint-red',
};
const reviewLabels: Record<ReviewEvent, string> = {
  APPROVE: 'Approve',
  COMMENT: 'Comment',
  REQUEST_CHANGES: 'Request changes',
};

export function PullRequestDetail({
  remote,
  repository,
  number,
  viewer,
  checkingOut,
  onCheckout,
  onChanged,
  onMerged,
  finish,
  onError,
  localBranch,
  onApplyPatch,
}: Props) {
  const [pr, setPr] = useState<PullRequest | null>(null);
  const [files, setFiles] = useState<PullRequestFile[] | null>(null);
  /** The last page of files loaded, and whether GitHub has more. */
  const [filePage, setFilePage] = useState({ page: 1, more: false });
  const [comments, setComments] = useState<PullRequestComment[]>([]);
  const [reviews, setReviews] = useState<PullRequestReview[]>([]);
  const [discussion, setDiscussion] = useState<IssueComment[]>([]);
  const [talk, setTalk] = useState<'loading' | 'complete' | 'partial' | 'failed'>('loading');
  const messages = useMemo(() => conversation(reviews, discussion), [reviews, discussion]);
  // Messages posted while the conversation is on show unfold into it.
  const messageKeys = useMemo(
    () => (talk === 'loading' ? null : messages.map((item) => item.key)),
    [talk, messages],
  );
  const newMessages = useNewKeys(messageKeys, String(number));
  // CI results for the head commit; null until loaded or when unavailable.
  const [checks, setChecks] = useState<Check[] | null>(null);
  const threads = useMemo(() => commentThreads(comments), [comments]);
  const {
    conversation: talking,
    threads: states,
    failed: talkFailed,
  } = useTalk(remote, number, viewer, onError);
  const unresolved = states.filter((thread) => !thread.resolved).length;
  // GitHub counts a pull request's reactions only on its issue.
  const [reactions, setReactions] = useState<ReactionCounts>();
  // Line comments waiting to go out with the review.
  const draftKey = reviewKey(remote, number);
  const [pending, setPending] = useState(() => loadReview(draftKey));
  const changePending = (change: (review: PendingReview) => PendingReview) => {
    // Read again, as it may have changed while a review was on its way.
    const next = change(loadReview(draftKey));
    saveReview(draftKey, next);
    setPending(next);
  };
  const pendingChanged = (id: number, body: string | null) =>
    changePending((review) => changeComment(review, id, body));
  const [open, setOpen] = useState<Set<string>>(new Set());
  // Files the signed-in person marked as viewed; null while unknown.
  const [viewed, setViewed] = useState<ViewedFiles | null>(null);
  const [loadError, setLoadError] = useState('');
  const [review, setReview] = useState('');
  const methods = mergeMethods(repository);
  const [picked, setMethod] = useState<MergeMethod>(methods[0]);
  // The repository's allowed methods can load after this view opens.
  const method = methods.includes(picked) ? picked : methods[0];
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState('');
  // Commits the base branch has that the head lacks; null while unknown.
  const [behind, setBehind] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  // Merged just now, so the local repository does not have it yet.
  const [justMerged, setJustMerged] = useState(false);
  const people = useRepositoryNames('assignees', remote, onError);
  const toast = useToast();
  const request = useRef(0);
  const merged = useChanged(pr?.merged, (before, now) => before === false && !!now, 900);
  useGrowth(`${!!pr || !!loadError} ${!!checks} ${talk !== 'loading'}`);
  const [pressed, setPressed] = useBrief(false, 600);

  function load() {
    const current = ++request.current;
    setLoadError('');
    setConfirming(false);
    void Promise.all([
      api.github<PullRequest>('pull', 1, remote.owner, remote.repo, number),
      api.github<PullRequestFile[]>('pull_files', 1, remote.owner, remote.repo, number),
    ])
      .then(([pr, files]) => {
        if (current !== request.current) return;
        setPr(pr);
        setFiles(files);
        setFilePage({ page: 1, more: files.length >= PAGE_SIZE });
        // Viewed marks are extra: without them, the files simply show no marks.
        void api
          .githubViewedFiles(remote.owner, remote.repo, number)
          .then((value) => current === request.current && setViewed(value))
          .catch(() => current === request.current && setViewed(null));
        setChecks(null);
        setBehind(null);
        // How far behind its base it is, also extra: only for open pull requests.
        if (pr.head.sha && pr.base?.ref && pr.state !== 'closed' && !pr.merged)
          void api
            .githubBehind(remote.owner, remote.repo, pr.base.ref, pr.head.sha)
            .then((count) => current === request.current && setBehind(count))
            .catch(() => undefined);
        // Checks are extra too, and need the head commit the pull request named.
        if (pr.head.sha)
          void api
            .githubChecks(remote.owner, remote.repo, pr.head.sha)
            .then((checks) => current === request.current && setChecks(checks))
            .catch(() => undefined);
      })
      .catch((error) => current === request.current && setLoadError(errorMessage(error)));
    // Comments are extra: the pull request still shows if they cannot load.
    setTalk('loading');
    talking.reload(true);
    void api
      .github<Issue>('issue', 1, remote.owner, remote.repo, number)
      .then((issue) => current === request.current && setReactions(issue.reactions))
      .catch(() => undefined);
    const all = <T,>(resource: string) =>
      loadPages((page) => api.github<T[]>(resource, page, remote.owner, remote.repo, number));
    void Promise.allSettled([
      all<PullRequestComment>('pull_comments'),
      all<PullRequestReview>('pull_reviews'),
      all<IssueComment>('issue_comments'),
    ]).then((results) => {
      if (current !== request.current) return;
      const [lines, reviews, discussion] = results;
      if (lines.status === 'fulfilled')
        setComments(
          // Deleted accounts have no user.
          lines.value.items.map((item) => ({ ...item, user: item.user ?? { login: 'ghost' } })),
        );
      if (reviews.status === 'fulfilled') setReviews(reviews.value.items);
      if (discussion.status === 'fulfilled') setDiscussion(discussion.value.items);
      setTalk(
        results.some((result) => result.status === 'rejected')
          ? 'failed'
          : results.some((result) => result.status === 'fulfilled' && !result.value.complete)
            ? 'partial'
            : 'complete',
      );
    });
  }
  async function loadMoreFiles() {
    const current = request.current;
    const page = filePage.page + 1;
    setBusy('files');
    try {
      const next = await api.github<PullRequestFile[]>(
        'pull_files',
        page,
        remote.owner,
        remote.repo,
        number,
      );
      if (current !== request.current) return;
      setFiles((files) => {
        const known = new Set(files?.map((file) => file.filename));
        return [...(files ?? []), ...next.filter((file) => !known.has(file.filename))];
      });
      setFilePage({ page, more: next.length >= PAGE_SIZE });
    } catch (error) {
      onError(errorMessage(error));
    } finally {
      setBusy('');
    }
  }
  useEffect(load, [remote.owner, remote.repo, number]);
  useEffect(() => setPending(loadReview(draftKey)), [draftKey]);

  async function send(label: string, run: () => Promise<unknown>, success: string) {
    setBusy(label);
    try {
      await run();
      toast.success(success);
      onChanged();
      load();
      return true;
    } catch (error) {
      onError(errorMessage(error));
      return false;
    } finally {
      setBusy('');
    }
  }

  /** Mark a file viewed, which also folds it away, or not; undone if GitHub refuses. */
  async function markViewed(path: string, mark: boolean) {
    const current = request.current;
    const change = (state: ViewedFiles | null, on: boolean): ViewedFiles | null =>
      state && {
        ...state,
        viewed: on
          ? [...state.viewed.filter((item) => item !== path), path]
          : state.viewed.filter((item) => item !== path),
        dismissed: state.dismissed.filter((item) => item !== path),
      };
    const before = viewed;
    setViewed((state) => change(state, mark));
    if (mark)
      setOpen((files) => {
        const next = new Set(files);
        next.delete(path);
        return next;
      });
    try {
      await api.githubPull(remote.owner, remote.repo, {
        action: 'viewed',
        number,
        path,
        viewed: mark,
      });
    } catch (error) {
      if (current === request.current) setViewed(before);
      onError(errorMessage(error));
    }
  }

  /** Post a line comment or a reply; the head SHA pins it to the reviewed diff. */
  async function comment(path: string, target: CommentTarget, body: string) {
    try {
      const posted = await api.githubPull<PullRequestComment>(
        remote.owner,
        remote.repo,
        'replyTo' in target
          ? { action: 'comment', number, body, replyTo: target.replyTo }
          : { action: 'comment', number, body, sha: pr?.head.sha, path, ...target },
      );
      setComments((current) => [...current, posted]);
      // Its thread is new to GitHub too, and can be resolved once it is known.
      if (!('replyTo' in target)) talking.reload();
      return true;
    } catch (error) {
      onError(errorMessage(error));
      return false;
    }
  }

  /** Ask someone for a review, or withdraw the request; the answer is the pull request. */
  async function toggleReviewer(login: string, remove: boolean) {
    try {
      const next = await api.githubPull<PullRequest>(remote.owner, remote.repo, {
        action: 'reviewer',
        number,
        login,
        remove,
      });
      setPr((pr) => pr && { ...pr, requested_reviewers: next.requested_reviewers });
    } catch (error) {
      onError(errorMessage(error));
    }
  }
  const change = (action: 'close' | 'reopen', message: string) =>
    void send(action, () => api.githubPull(remote.owner, remote.repo, { action, number }), message);
  const setDraft = (draft: boolean) =>
    void send(
      'draft',
      () => api.githubPull(remote.owner, remote.repo, { action: 'draft', number, draft }),
      draft ? 'Converted to a draft.' : 'Ready for review.',
    );

  function submitReview(event: ReviewEvent) {
    const sent = pending;
    void send(
      event,
      async () => {
        await api.githubPull(remote.owner, remote.repo, {
          action: 'review',
          number,
          event,
          body: review.trim(),
          ...(sent.comments.length
            ? { sha: sent.sha, comments: sent.comments.map(({ id: _, ...comment }) => comment) }
            : {}),
        });
        // Anything added while it was on its way stays for the next one.
        const ids = new Set(sent.comments.map((item) => item.id));
        changePending((review) => ({
          ...review,
          comments: review.comments.filter((item) => !ids.has(item.id)),
        }));
      },
      event === 'APPROVE'
        ? 'Approved.'
        : event === 'COMMENT'
          ? sent.comments.length
            ? 'Review sent.'
            : 'Comment posted.'
          : 'Changes requested.',
    ).then((done) => done && setReview(''));
  }

  /** Closed pull requests take no reviews, but they still take comments. */
  async function postComment() {
    const current = request.current;
    setBusy('COMMENT');
    try {
      const posted = await api.githubIssue<IssueComment>(remote.owner, remote.repo, {
        action: 'comment',
        number,
        body: review.trim(),
      });
      if (current === request.current) setDiscussion((list) => [...list, posted]);
      setReview('');
      toast.success('Comment posted.');
    } catch (error) {
      onError(errorMessage(error));
    } finally {
      setBusy('');
    }
  }

  if (loadError)
    return (
      <div className="pr-detail">
        <div className="notice error">{loadError}</div>
        <button onClick={load}>
          <RefreshCw size={13} /> Try again
        </button>
      </div>
    );
  if (!pr) return <p className="subtle-empty loading-message">Loading pull request…</p>;

  const settled = pr.merged || pr.state === 'closed';
  const stale = pending.comments.length > 0 && pending.sha !== pr.head.sha;

  const pendingList = pending.comments.length > 0 && (
    <div className="pr-pending" role="group" aria-label="Pending comments">
      <p className={settled || stale ? 'pr-blocker' : 'pr-note'}>
        {count(pending.comments.length, 'comment')}{' '}
        {settled
          ? 'never sent. Remove what you do not need.'
          : stale
            ? 'written for an earlier version of this pull request. Send or remove them before adding more.'
            : 'will be sent with your review.'}
      </p>
      {pending.comments.map((item) => (
        <Pending
          key={item.id}
          comment={item}
          place={`${item.path}:${item.line}`}
          remote={remote}
          onError={onError}
          onPending={pendingChanged}
        />
      ))}
    </div>
  );
  const own = !!viewer && viewer === pr.user.login;
  const blocker = mergeBlocker(pr);
  // GitHub can merge it itself once reviews and checks pass.
  const autoMerge = !!blocker && !pr.auto_merge && canAutoMerge(pr, repository);
  // Someone asked again is listed as a reviewer, until they answer.
  const standing = reviewStates(reviews).filter(
    ({ login }) => !pr.requested_reviewers?.some((person) => person.login === login),
  );

  return (
    <ConversationContext.Provider value={talking}>
      <div className="pr-detail" aria-label={`Pull request #${pr.number}`}>
        <div className="pr-meta">
          <span
            className={`pr-state ${pullState(pr).toLowerCase()}${merged ? ' just-merged' : ''}`}
          >
            {pullState(pr)}
          </span>
          <span className="pr-branches">
            <code data-tooltip={pr.head.ref}>{pr.head.ref}</code>
            <span aria-label="into">→</span>
            <code data-tooltip={pr.base?.ref}>{pr.base?.ref}</code>
          </span>
          <button
            data-tooltip="Edit title and description"
            aria-label="Edit title and description"
            disabled={!!busy || editing}
            onClick={() => setEditing(true)}
          >
            <Pencil size={13} />
          </button>
          <button
            data-tooltip="Refresh pull request"
            aria-label="Refresh pull request"
            disabled={!!busy}
            onClick={() => {
              setPressed(true);
              load();
            }}
          >
            <RefreshIcon size={13} busy={pressed || talk === 'loading'} />
          </button>
        </div>
        {editing ? (
          <EditForm
            item={pr}
            label="Edit pull request"
            busy={busy === 'edit'}
            onCancel={() => setEditing(false)}
            onSave={(title, body) =>
              void send(
                'edit',
                () =>
                  api.githubPull(remote.owner, remote.repo, {
                    action: 'edit',
                    number,
                    title,
                    body,
                  }),
                'Pull request updated.',
              ).then((saved) => saved && setEditing(false))
            }
          />
        ) : (
          <div className="pr-body">
            {pr.body ? (
              <Markdown text={pr.body} remote={remote} onError={onError} />
            ) : (
              <p>No description provided.</p>
            )}
            <Reactions subject="issue" id={pr.number} counts={reactions} />
          </div>
        )}
        {!settled && (
          <ToggleList
            title="Reviewers"
            empty="None requested"
            chosen={[
              ...(pr.requested_reviewers ?? []).map((person) => person.login),
              ...(pr.requested_teams ?? []).map((team) => team.name),
            ]}
            locked={(pr.requested_teams ?? []).map((team) => team.name)}
            // GitHub does not let authors review their own pull requests.
            choices={people.names?.filter((name) => name !== pr.user.login) ?? null}
            avatars={{ ...people.avatars, ...avatarsOf(pr.requested_reviewers) }}
            disabled={!!busy}
            onOpen={people.load}
            onToggle={toggleReviewer}
          />
        )}
        {standing.length > 0 && (
          <ul className="pr-checks pr-standing" aria-label="Reviews">
            {standing.map(({ login, approved }) => (
              <li key={login} className={approved ? 'success' : 'failure'}>
                {approved ? (
                  <CircleCheck size={14} aria-hidden="true" />
                ) : (
                  <CircleX size={14} aria-hidden="true" />
                )}
                <span className="check-name">
                  <strong>{login}</strong>{' '}
                  {reviewNotes[approved ? 'APPROVED' : 'CHANGES_REQUESTED']}
                </span>
              </li>
            ))}
          </ul>
        )}
        {checks && checks.length > 0 && (
          <>
            <div className="section-heading">
              Checks <b>{checks.length}</b>
              <span className={`check-summary ${checksSummary(checks)}`}>{checkLabel(checks)}</span>
            </div>
            <CheckList checks={checks} remote={remote} onError={onError} />
          </>
        )}

        <div className="section-heading">
          Files <b>{pr.changed_files ?? files?.length ?? '…'}</b>
          {viewed && files && (
            <span className="pr-viewed-count">
              {viewed.viewed.length} of {pr.changed_files ?? files.length} viewed
            </span>
          )}
          {unresolved > 0 && (
            <span className="check-summary pending">{count(unresolved, 'unresolved thread')}</span>
          )}
          <span className="pr-stats">
            <span className="file-added">+{pr.additions ?? 0}</span>{' '}
            <span className="file-removed">−{pr.deletions ?? 0}</span>
          </span>
        </div>
        {files?.map((file) => {
          const expanded = open.has(file.filename);
          const said = comments.filter((item) => item.path === file.filename).length;
          const waiting = pending.comments.filter((item) => item.path === file.filename);
          const seen = !!viewed?.viewed.includes(file.filename);
          return (
            <div className={`pr-file${seen ? ' viewed' : ''}`} key={file.filename}>
              <div className="pr-file-row">
                <button
                  aria-expanded={expanded}
                  onClick={() =>
                    setOpen((current) => {
                      const next = new Set(current);
                      if (expanded) next.delete(file.filename);
                      else next.add(file.filename);
                      return next;
                    })
                  }
                >
                  <ChevronRight className="turning-chevron" size={13} aria-hidden="true" />
                  <FileIcon path={file.filename} />
                  <span className="pr-file-name">{file.filename}</span>
                  <span className="file-added">+{file.additions}</span>
                  <span className="file-removed">−{file.deletions}</span>
                  {said > 0 && (
                    <span className="pr-file-comments" aria-label={`${said} comments`}>
                      <MessageSquare size={11} aria-hidden="true" />
                      {said}
                    </span>
                  )}
                  {viewed?.dismissed.includes(file.filename) && (
                    <span className="pr-file-changed" data-tooltip="Changed since you viewed it">
                      Changed
                    </span>
                  )}
                </button>
                {viewed && (
                  <label className="pr-file-viewed">
                    <input
                      type="checkbox"
                      aria-label={`Viewed ${file.filename}`}
                      checked={seen}
                      onChange={(event) => void markViewed(file.filename, event.target.checked)}
                    />
                    Viewed
                  </label>
                )}
              </div>
              {expanded &&
                (file.patch ? (
                  <PatchView
                    patch={file.patch}
                    file={file.filename}
                    onApplyPatch={
                      pr.state === 'open' &&
                      (localBranch === pr.head.ref || localBranch === `pr/${pr.number}`)
                        ? onApplyPatch
                        : undefined
                    }
                    remote={remote}
                    onError={onError}
                    threads={threads.get(file.filename)}
                    // Line numbers of an earlier version would put them on the wrong lines.
                    pending={stale ? [] : waiting}
                    onPending={pendingChanged}
                    onEdited={(id, body) =>
                      setComments((list) =>
                        list.map((item) => (item.id === id ? { ...item, body } : item)),
                      )
                    }
                    onDeleted={(id) => setComments((list) => list.filter((item) => item.id !== id))}
                    onAddToReview={
                      pr.head.sha && canAdd(pending, pr.head.sha)
                        ? (target, body) =>
                            changePending((review) =>
                              addComment(review, pr.head.sha!, {
                                path: file.filename,
                                ...target,
                                body,
                              }),
                            )
                        : undefined
                    }
                    onComment={
                      pr.state !== 'closed' && pr.head.sha
                        ? (target, body) => comment(file.filename, target, body)
                        : undefined
                    }
                  />
                ) : (
                  <p className="subtle-empty">No text preview for this file.</p>
                ))}
            </div>
          );
        })}
        {files && (pr.changed_files ?? 0) > files.length && (
          <div className="pr-more">
            {filePage.more ? (
              <button disabled={!!busy} onClick={() => void loadMoreFiles()}>
                {busy === 'files' && <Spinner />}
                Load more files ({files.length} of {pr.changed_files})
              </button>
            ) : (
              <p className="subtle-empty">
                Showing the first {files.length} files. Open the pull request on GitHub for the
                rest.
              </p>
            )}
          </div>
        )}

        <div className="section-heading">
          Conversation <b>{messages.length}</b>
        </div>
        {messages.map((item) => (
          <Comment
            key={item.key}
            arrived={newMessages.has(item.key)}
            author={item.author}
            avatarUrl={item.avatarUrl}
            at={item.at}
            body={item.body}
            note={
              item.review && reviewNotes[item.review] ? (
                <span className={`review-note ${item.review.toLowerCase()}`}>
                  {reviewNotes[item.review]}{' '}
                </span>
              ) : undefined
            }
            remote={remote}
            onError={onError}
            source={{
              subject: item.subject,
              id: item.id,
              counts: item.reactions,
              onEdited: (body) =>
                item.subject === 'review'
                  ? setReviews((list) =>
                      list.map((review) => (review.id === item.id ? { ...review, body } : review)),
                    )
                  : setDiscussion((list) =>
                      list.map((comment) =>
                        comment.id === item.id ? { ...comment, body } : comment,
                      ),
                    ),
              onDeleted:
                item.subject === 'review'
                  ? undefined
                  : () => setDiscussion((list) => list.filter((comment) => comment.id !== item.id)),
            }}
          />
        ))}
        {talk === 'failed' || talkFailed ? (
          <div className="notice error">
            Some comments or reviews could not be loaded. Refresh the pull request to try again.
          </div>
        ) : talk === 'partial' ? (
          <p className="subtle-empty">
            Some comments or reviews are not shown. Open the pull request on GitHub for the rest.
          </p>
        ) : (
          !messages.length && (
            <p className={`subtle-empty${talk === 'loading' ? ' loading-message' : ''}`}>
              {talk === 'loading' ? 'Loading comments…' : 'No comments yet.'}
            </p>
          )
        )}

        {!settled && (
          <>
            <div className="section-heading">Review</div>
            <div className="pr-section">
              {pendingList}
              <SuggestField
                aria-label="Review comment"
                rows={3}
                placeholder={own ? 'Comment on your pull request' : 'Leave a review comment'}
                value={review}
                disabled={!!busy}
                onValue={setReview}
              />
              <div className="button-row review-actions">
                {(['APPROVE', 'COMMENT', 'REQUEST_CHANGES'] as const).map((event) => {
                  const Icon = reviewIcons[event];
                  return (
                    <button
                      key={event}
                      className={reviewTints[event]}
                      disabled={
                        !!busy ||
                        (event !== 'APPROVE' &&
                          !review.trim() &&
                          !(event === 'COMMENT' && pending.comments.length > 0)) ||
                        (own && event !== 'COMMENT')
                      }
                      data-tooltip={
                        own && event !== 'COMMENT'
                          ? 'GitHub does not allow reviewing your own pull request'
                          : undefined
                      }
                      onClick={() => submitReview(event)}
                    >
                      {busy === event ? <Spinner /> : <Icon size={13} />}
                      {busy === event ? 'Sending…' : reviewLabels[event]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="section-heading">Merge</div>
            <div className="pr-section">
              {!!behind && !pr.merged && pr.state !== 'closed' && (
                <div className="pr-behind" role="group" aria-label="Update branch">
                  <p className="pr-note">
                    This branch is {behind} {behind === 1 ? 'commit' : 'commits'} behind{' '}
                    <code>{pr.base?.ref}</code>.
                  </p>
                  <button
                    disabled={!!busy || !pr.head.sha}
                    data-tooltip={`Merge ${pr.base?.ref} into ${pr.head.ref} on GitHub`}
                    onClick={() =>
                      void send(
                        'update',
                        () =>
                          api.githubPull(remote.owner, remote.repo, {
                            action: 'update_branch',
                            number,
                            sha: pr.head.sha ?? '',
                          }),
                        `Updating ${pr.head.ref} with ${pr.base?.ref} on GitHub.`,
                      ).then((sent) => {
                        // GitHub merges in the background; look again once it has.
                        if (sent) window.setTimeout(load, 4000);
                      })
                    }
                  >
                    {busy === 'update' ? <Spinner /> : <GitMerge size={14} />}
                    Update branch
                  </button>
                </div>
              )}
              {blocker ? (
                <>
                  <p className="pr-blocker">{blocker}</p>
                  {pr.draft && (
                    <button className="primary" disabled={!!busy} onClick={() => setDraft(false)}>
                      {busy === 'draft' && <Spinner />}
                      Ready for review
                    </button>
                  )}
                </>
              ) : null}
              {pr.auto_merge && (
                <div className="pr-auto-merge" role="group" aria-label="Auto-merge">
                  <p className="pr-note">
                    Auto-merge is on ({mergeLabel[pr.auto_merge.merge_method]}). GitHub merges it
                    once reviews and checks pass.
                  </p>
                  <button
                    disabled={!!busy}
                    onClick={() =>
                      void send(
                        'auto',
                        () =>
                          api.githubPull(remote.owner, remote.repo, {
                            action: 'auto_merge',
                            number,
                            enable: false,
                          }),
                        'Turned off auto-merge.',
                      )
                    }
                  >
                    {busy === 'auto' && <Spinner />}
                    Turn off auto-merge
                  </button>
                </div>
              )}
              {(!blocker || autoMerge) && (
                <label>
                  Merge method
                  <ChoicePicker
                    label="Merge method"
                    value={method}
                    disabled={!!busy}
                    choices={methods.map((value) => ({ value, label: mergeLabel[value] }))}
                    onChange={(value) => {
                      setMethod(value as MergeMethod);
                      setConfirming(false);
                    }}
                  />
                </label>
              )}
              {autoMerge && (
                <button
                  className="primary"
                  disabled={!!busy || !pr.head.sha}
                  onClick={() =>
                    void send(
                      'auto',
                      () =>
                        api.githubPull(remote.owner, remote.repo, {
                          action: 'auto_merge',
                          number,
                          enable: true,
                          method,
                          sha: pr.head.sha ?? '',
                        }),
                      'GitHub will merge this once reviews and checks pass.',
                    )
                  }
                >
                  {busy === 'auto' ? <Spinner /> : <GitMerge size={14} />}
                  Merge when ready
                </button>
              )}
              {confirming && !blocker ? (
                <div className="pr-confirm" role="group" aria-label="Confirm merge">
                  <p>
                    {mergeLabel[method]} #{pr.number} into <code>{pr.base?.ref}</code> on GitHub?
                    Only the reviewed head ({pr.head.sha?.slice(0, 8)}) will be merged.
                  </p>
                  <div className="button-row">
                    <button disabled={!!busy} onClick={() => setConfirming(false)}>
                      Cancel
                    </button>
                    <button
                      className="primary"
                      disabled={!!busy}
                      onClick={() =>
                        void send(
                          'merge',
                          async () => {
                            await api.githubPull(remote.owner, remote.repo, {
                              action: 'merge',
                              number,
                              method,
                              sha: pr.head.sha ?? '',
                            });
                            setJustMerged(true);
                            onMerged({ ...pr, state: 'closed', merged: true });
                          },
                          `Merged into ${pr.base?.ref} on GitHub.`,
                        )
                      }
                    >
                      {busy === 'merge' && <Spinner />}
                      {busy === 'merge' ? 'Merging…' : 'Confirm merge'}
                    </button>
                  </div>
                </div>
              ) : (
                !autoMerge &&
                !pr.auto_merge && (
                  <button
                    className="primary"
                    disabled={!!busy || !!blocker || !pr.head.sha}
                    onClick={() => setConfirming(true)}
                  >
                    <GitMerge size={14} /> Merge pull request
                  </button>
                )
              )}
            </div>
          </>
        )}

        {settled && (
          <div className="pr-section">
            {pendingList}
            <SuggestField
              aria-label="Pull request comment"
              rows={3}
              placeholder="Leave a comment"
              value={review}
              disabled={!!busy}
              onValue={setReview}
            />
            <div className="button-row">
              <button
                className="tint-accent"
                disabled={!!busy || !review.trim()}
                onClick={() => void postComment()}
              >
                {busy === 'COMMENT' ? <Spinner /> : <MessageSquare size={13} />}
                {busy === 'COMMENT' ? 'Posting…' : 'Comment'}
              </button>
            </div>
          </div>
        )}

        {pr.merged && finish && (justMerged || finish.branches(pr).length > 0) && (
          <FinishUp pr={pr} own={own} finish={finish} onDone={() => setJustMerged(false)} />
        )}

        <div className="button-row pr-actions">
          {!settled && (
            <button
              className="tint-accent"
              disabled={!!busy || checkingOut}
              data-tooltip={`Switches to pr/${number}. If you already have that branch, it is kept as it is; merge the fetched updates when you want them.`}
              onClick={onCheckout}
            >
              {checkingOut ? <Spinner /> : <GitBranch size={13} />}
              Check out locally
            </button>
          )}
          {!settled && !pr.draft && (
            <button className="tint-amber" disabled={!!busy} onClick={() => setDraft(true)}>
              {busy === 'draft' ? <Spinner /> : <GitPullRequestDraft size={13} />}
              Convert to draft
            </button>
          )}
          {!settled && (
            <button
              className="tint-red"
              disabled={!!busy}
              onClick={() => change('close', `Closed #${number} without merging.`)}
            >
              {busy === 'close' ? <Spinner /> : <GitPullRequestClosed size={13} />}
              Close pull request
            </button>
          )}
          {settled && !pr.merged && (
            <button
              className="tint-green"
              disabled={!!busy}
              onClick={() => change('reopen', `Reopened #${number}.`)}
            >
              {busy === 'reopen' && <Spinner />}
              Reopen pull request
            </button>
          )}
          <button
            className="tint-accent"
            onClick={() =>
              void api.openUrl(pr.html_url).catch((error) => onError(errorMessage(error)))
            }
          >
            <ExternalLink size={13} /> Open on GitHub
          </button>
        </div>
      </div>
    </ConversationContext.Provider>
  );
}

/** What the local repository still needs once a pull request is merged. */
function FinishUp({
  pr,
  own,
  finish,
  onDone,
}: {
  pr: PullRequest;
  own: boolean;
  finish: FinishPull;
  onDone: () => void;
}) {
  const branches = finish.branches(pr);
  // Someone else's branch, or one that seems to be kept for good, is left by default.
  const [remove, setRemove] = useState(
    own && !/^(dev|develop|development|staging|production|release)\b/i.test(pr.head.ref),
  );
  const [running, setRunning] = useState(false);
  const blocker = finish.blocker(pr);
  const action = finish.current === pr.base?.ref ? 'Pull' : 'Switch to';
  return (
    <>
      <div className="section-heading">Finish up</div>
      <div className="pr-section" role="group" aria-label="Finish up">
        <p className={blocker ? 'pr-blocker' : 'pr-note'}>
          {blocker || (
            <>
              {action} <code>{pr.base?.ref}</code>
              {action === 'Pull' ? '' : ' and pull'} to get the merged work on this computer.
            </>
          )}
        </p>
        {branches.length > 0 && (
          <label className="pr-remove-branch">
            <input
              type="checkbox"
              checked={remove}
              disabled={running}
              onChange={(event) => setRemove(event.target.checked)}
            />
            <span>Then delete {branchPlaces(branches)}</span>
          </label>
        )}
        <button
          className="primary"
          disabled={running || !!blocker}
          onClick={() => {
            setRunning(true);
            void finish
              .run(pr, remove ? branches : [])
              .then((done) => done && onDone())
              .finally(() => setRunning(false));
          }}
        >
          {running && <Spinner />}
          {running
            ? 'Finishing up…'
            : `${action} ${pr.base?.ref}${action === 'Pull' ? '' : ' and pull'}`}
        </button>
      </div>
    </>
  );
}

/** The title and description of a pull request or issue. */
export function EditForm({
  item: pr,
  label,
  busy,
  onSave,
  onCancel,
}: {
  item: Pick<PullRequest, 'title' | 'body'>;
  label: string;
  busy: boolean;
  onSave: (title: string, body: string) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(pr.title);
  const [body, setBody] = useState(pr.body ?? '');
  return (
    <form
      className="pr-form pr-section"
      aria-label={label}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSave(title.trim(), body);
      }}
    >
      <label>
        Title
        <input
          autoFocus
          required
          maxLength={256}
          value={title}
          disabled={busy}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label>
        Description
        <SuggestField rows={8} value={body} disabled={busy} onValue={setBody} />
      </label>
      <div className="button-row">
        <button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" disabled={busy || !title.trim()}>
          {busy && <Spinner />}
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
