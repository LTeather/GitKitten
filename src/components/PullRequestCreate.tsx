import { ChoicePicker } from './ChoicePicker';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CircleDot, GitPullRequestCreate, X } from 'lucide-react';
import { api } from '../api';
import type { GitHubRemote, PullRequest } from '../github';
import { branchIssue, withClosing, withoutClosing, type Issue } from '../issues';
import { errorMessage, shortRef, type Snapshot, type Template } from '../types';
import { useTemplates } from '../hooks/useTemplates';
import { Spinner } from './Spinner';
import { SuggestField } from './SuggestField';
import { TemplatePicker } from './TemplatePicker';

interface Props {
  remote: GitHubRemote;
  snapshot: Snapshot;
  defaultBase: string;
  onCreated: (pr: PullRequest) => void;
  onCancel: () => void;
}

/**
 * The head branch is the current branch's upstream on the GitHub remote, so the
 * pull request always shows commits that are already pushed.
 */
export function headBranch(snapshot: Snapshot, remote: GitHubRemote) {
  const prefix = `${remote.remote}/`;
  return snapshot.upstream?.startsWith(prefix) ? snapshot.upstream.slice(prefix.length) : null;
}

/** The branches of the GitHub remote, as last fetched. */
export const remoteBranches = (snapshot: Snapshot, remote: GitHubRemote) =>
  snapshot.references
    .map((ref) => ref.name)
    .filter((name) => name.startsWith(`refs/remotes/${remote.remote}/`) && !name.endsWith('/HEAD'))
    .map((name) => shortRef(name).slice(remote.remote.length + 1));

export function PullRequestCreate({ remote, snapshot, defaultBase, onCreated, onCancel }: Props) {
  const head = headBranch(snapshot, remote);
  const bases = remoteBranches(snapshot, remote).filter((name) => name !== head);
  const [base, setBase] = useState(
    bases.includes(defaultBase) || !bases.length ? defaultBase : bases[0],
  );
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [draft, setDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const templates = useTemplates(snapshot.root).pull;
  const [template, setTemplate] = useState('');
  // The open issue the branch was named after, which the pull request will close.
  const [linked, setLinked] = useState<Issue | null>(null);
  // Until the description is typed in, a template or linked issue fills it.
  const typed = useRef(false);
  const fill = (next: Template | null, issue: Issue | null) => {
    const text = next?.body.trimEnd() ?? '';
    setBody(issue ? withClosing(text, issue.number) : text);
  };
  // A repository with one template starts every pull request from it, as on GitHub.
  const only = templates.length === 1 ? templates[0] : null;
  useEffect(() => {
    if (!only || typed.current) return;
    setTemplate(only.name);
    fill(only, linked);
    // Filled once, when the templates arrive.
  }, [only]);
  const branch = head ?? snapshot.branch;
  useEffect(() => {
    const number = branchIssue(branch);
    if (!number) return;
    let current = true;
    void api
      .github<Issue>('issue', 1, remote.owner, remote.repo, number)
      .then((issue) => {
        if (!current || issue.pull_request || issue.state !== 'open') return;
        setLinked(issue);
        setTitle((title) => title || issue.title);
        setBody((body) => withClosing(body, issue.number));
      })
      // Without the issue, the pull request is simply not linked.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [branch, remote.owner, remote.repo]);

  const blocker = !head
    ? `Push ${snapshot.branch} to ${remote.remote} first. Pull requests use the pushed branch.`
    : snapshot.ahead > 0
      ? `${snapshot.ahead} local ${snapshot.ahead === 1 ? 'commit is' : 'commits are'} not pushed yet. Push first so the pull request includes ${snapshot.ahead === 1 ? 'it' : 'them'}.`
      : head === base
        ? 'Choose a base branch different from the head branch.'
        : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (blocker || !head || !title.trim()) return;
    setBusy(true);
    setError('');
    try {
      onCreated(
        await api.githubPull<PullRequest>(remote.owner, remote.repo, {
          action: 'create',
          title: title.trim(),
          body,
          head,
          base,
          draft,
        }),
      );
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="github-card pr-form" onSubmit={(event) => void submit(event)}>
      <strong>
        <GitPullRequestCreate size={15} /> New pull request
      </strong>
      <p>
        {remote.owner}/{remote.repo}: <code>{head ?? snapshot.branch}</code> into{' '}
        <code>{base}</code>
      </p>
      {blocker && <div className="notice">{blocker}</div>}
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      <label>
        Base branch
        <ChoicePicker
          label="Base branch"
          value={base}
          disabled={busy}
          onChange={setBase}
          choices={(bases.length ? bases : [defaultBase]).map((name) => ({
            value: name,
            label: name,
          }))}
        />
      </label>
      {linked && (
        <div className="pr-linked-issue" role="group" aria-label="Linked issue">
          <CircleDot size={14} className="state-icon open" aria-hidden="true" />
          <span>
            Closes <strong>#{linked.number}</strong> {linked.title}
          </span>
          <button
            type="button"
            aria-label={`Do not close #${linked.number}`}
            data-tooltip="Do not close this issue"
            disabled={busy}
            onClick={() => {
              setBody((body) => withoutClosing(body, linked.number));
              setLinked(null);
            }}
          >
            <X size={13} />
          </button>
        </div>
      )}
      <TemplatePicker
        templates={templates}
        chosen={template}
        disabled={busy}
        onChoose={(next) => {
          setTemplate(next?.name ?? '');
          fill(next, linked);
        }}
      />
      <label>
        Title
        <input
          required
          maxLength={256}
          value={title}
          disabled={busy}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="What does this change?"
        />
      </label>
      <label>
        Description
        <SuggestField
          rows={5}
          value={body}
          disabled={busy}
          onValue={(value) => {
            typed.current = true;
            setBody(value);
          }}
          placeholder="Why it changes, and how to test it"
        />
      </label>
      <label className="pr-draft">
        <input
          type="checkbox"
          checked={draft}
          disabled={busy}
          onChange={(event) => setDraft(event.target.checked)}
        />
        Create as draft
      </label>
      <div className="button-row">
        <button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" disabled={busy || !!blocker || !title.trim()}>
          {busy && <Spinner />}
          {busy ? 'Creating…' : draft ? 'Create draft pull request' : 'Create pull request'}
        </button>
      </div>
    </form>
  );
}
