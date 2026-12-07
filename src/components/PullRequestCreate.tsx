import { ChoicePicker } from './ChoicePicker';
import { useState, type FormEvent } from 'react';
import { GitPullRequestCreate } from 'lucide-react';
import { api } from '../api';
import type { GitHubRemote, PullRequest } from '../github';
import { errorMessage, shortRef, type Snapshot } from '../types';
import { Spinner } from './Spinner';
import { SuggestField } from './SuggestField';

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
          onValue={setBody}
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
