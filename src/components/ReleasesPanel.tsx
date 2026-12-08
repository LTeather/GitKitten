import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, ExternalLink, FilePenLine, Pencil, Sparkles, Tag, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { GitHubRemote } from '../github';
import { formatBytes } from '../images';
import {
  releaseTitle,
  sortTags,
  tagState,
  validTag,
  type Release,
  type ReleaseText,
} from '../releases';
import { errorMessage, type Snapshot } from '../types';
import { ChoicePicker } from './ChoicePicker';
import { DateText } from './DateText';
import { ItemCard } from './ItemCard';
import { Markdown } from './Markdown';
import { Pagination } from './Pagination';
import { headBranch, remoteBranches } from './PullRequestCreate';
import { Spinner } from './Spinner';
import { SuggestField } from './SuggestField';
import { useToast } from './Toasts';

const tagsOf = (snapshot: Snapshot | null) =>
  (snapshot?.references ?? [])
    .filter((ref) => ref.name.startsWith('refs/tags/'))
    .map((ref) => ref.name.slice('refs/tags/'.length));
const stateOf = (release: Release) =>
  release.draft ? 'Draft' : release.prerelease ? 'Pre-release' : 'Published';

interface Props {
  remote: GitHubRemote;
  snapshot: Snapshot | null;
  /** Changes when the panel's refresh button is used. */
  generation: number;
  onLoading: (loading: boolean) => void;
  onError: (message: string) => void;
  onSettings: () => void;
}

export function ReleasesPanel({
  remote,
  snapshot,
  generation,
  onLoading,
  onError,
  onSettings,
}: Props) {
  const [page, setPage] = useState(1);
  const [releases, setReleases] = useState<Release[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => onLoading(loading), [loading, onLoading]);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const { owner, repo } = remote;

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void api
      .github<Release[]>('releases', page, owner, repo)
      .then((list) => {
        if (!current) return;
        setReleases(list);
        setMore(list.length >= 50);
      })
      .catch((error) => {
        if (!current) return;
        setReleases([]);
        setMore(false);
        setError(errorMessage(error));
      })
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [owner, repo, page, generation]);

  const form = { remote, snapshot };
  return (
    <>
      {creating ? (
        <ReleaseForm
          {...form}
          taken={releases.map((release) => release.tag_name)}
          onCancel={() => setCreating(false)}
          onSaved={(release) => {
            setCreating(false);
            setSelected(release.id);
            // GitHub's list can lag behind, so show it straight away.
            if (page === 1) setReleases((list) => [release, ...list]);
            else setPage(1);
          }}
        />
      ) : (
        <div className="pr-toolbar issue-toolbar">
          <span>Releases</span>
          <button className="primary" onClick={() => setCreating(true)}>
            <Tag size={14} /> New release
          </button>
        </div>
      )}
      {error && (
        <div className="notice error" role="alert">
          <p>{error}</p>
          <button onClick={onSettings}>GitHub settings</button>
        </div>
      )}
      {loading && !releases.length && (
        <p className="subtle-empty loading-message">Loading releases…</p>
      )}
      {releases.map((release) => {
        const open = selected === release.id;
        return (
          <ItemCard
            key={release.id}
            icon={
              release.draft ? (
                <FilePenLine size={15} className="state-icon draft" aria-hidden="true" />
              ) : (
                <Tag
                  size={15}
                  className={`state-icon ${release.prerelease ? 'draft' : 'open'}`}
                  aria-hidden="true"
                />
              )
            }
            title={releaseTitle(release)}
            open={open}
            onToggle={() => setSelected(open ? null : release.id)}
            meta={
              <>
                {release.tag_name} · {stateOf(release) !== 'Published' && `${stateOf(release)} · `}
                <DateText value={release.published_at ?? release.created_at} />
              </>
            }
          >
            <ReleaseDetail
              {...form}
              release={release}
              onError={onError}
              onChanged={(next) =>
                setReleases((list) =>
                  list.flatMap((item) => (item.id !== release.id ? [item] : next ? [next] : [])),
                )
              }
            />
          </ItemCard>
        );
      })}
      {!loading && !error && !releases.length && <p className="subtle-empty">No releases yet.</p>}
      <Pagination page={page} more={more} loading={loading} onPage={setPage} />
    </>
  );
}

function ReleaseDetail({
  remote,
  snapshot,
  release,
  onError,
  onChanged,
}: {
  remote: GitHubRemote;
  snapshot: Snapshot | null;
  release: Release;
  onError: (message: string) => void;
  /** With null once it is deleted. */
  onChanged: (release: Release | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const open = (url: string) =>
    void api.openUrl(url).catch((error) => onError(errorMessage(error)));

  async function remove() {
    setBusy(true);
    try {
      await api.githubRelease(remote.owner, remote.repo, {
        action: 'delete_draft',
        id: release.id,
      });
      toast.success('Draft deleted.');
      onChanged(null);
    } catch (error) {
      onError(errorMessage(error));
      setBusy(false);
    }
  }

  if (editing)
    return (
      <ReleaseForm
        remote={remote}
        snapshot={snapshot}
        release={release}
        taken={[]}
        onCancel={() => setEditing(false)}
        onSaved={(next) => {
          setEditing(false);
          onChanged(next);
        }}
      />
    );
  return (
    <div className="pr-detail" aria-label={`Release ${release.tag_name}`}>
      <div className="pr-meta">
        <span className={`pr-state ${release.draft || release.prerelease ? 'draft' : 'open'}`}>
          {stateOf(release)}
        </span>
        {release.author && <span>{release.author.login}</span>}
      </div>
      <div className="pr-body">
        {release.body?.trim() ? (
          <Markdown text={release.body} remote={remote} onError={onError} />
        ) : (
          <p>No release notes.</p>
        )}
      </div>
      {release.assets.length > 0 && (
        <>
          <div className="section-heading">
            Files <b>{release.assets.length}</b>
          </div>
          <ul className="release-files">
            {release.assets.map((asset) => (
              <li key={asset.id}>
                <button
                  data-tooltip="Download in your browser"
                  onClick={() => open(asset.browser_download_url)}
                >
                  <Download size={13} aria-hidden="true" />
                  <span>{asset.name}</span>
                  <small>
                    {formatBytes(asset.size)} · {asset.download_count.toLocaleString()}{' '}
                    {asset.download_count === 1 ? 'download' : 'downloads'}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {deleting && (
        <div className="pr-section">
          <div className="pr-confirm" role="group" aria-label="Confirm deletion">
            <p>Delete this draft on GitHub, with its notes and files? This cannot be undone.</p>
            <div className="button-row">
              <button autoFocus disabled={busy} onClick={() => setDeleting(false)}>
                Cancel
              </button>
              <button className="danger" disabled={busy} onClick={() => void remove()}>
                {busy && <Spinner />}
                {busy ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="button-row pr-actions">
        <button className="tint-accent" disabled={busy} onClick={() => setEditing(true)}>
          <Pencil size={13} /> {release.draft ? 'Edit or publish…' : 'Edit…'}
        </button>
        {release.draft && !deleting && (
          <button className="tint-red" onClick={() => setDeleting(true)}>
            <Trash2 size={13} /> Delete draft…
          </button>
        )}
        <button className="tint-accent" onClick={() => open(release.html_url)}>
          <ExternalLink size={13} /> Open on GitHub
        </button>
      </div>
    </div>
  );
}

/** Write a new release, or change one. Drafts can still get another tag. */
function ReleaseForm({
  remote,
  snapshot,
  release,
  taken,
  onSaved,
  onCancel,
}: {
  remote: GitHubRemote;
  snapshot: Snapshot | null;
  release?: Release;
  /** Tags that have a release. */
  taken: string[];
  onSaved: (release: Release) => void;
  onCancel: () => void;
}) {
  const { owner, repo } = remote;
  const published = !!release && !release.draft;
  const tags = tagsOf(snapshot);
  const branches = snapshot ? remoteBranches(snapshot, remote) : [];
  const [tag, setTag] = useState(release?.tag_name ?? '');
  const [onGitHub, setOnGitHub] = useState<boolean | null>(published ? true : null);
  const [target, setTarget] = useState(() => {
    const wished = release?.target_commitish;
    if (wished && branches.includes(wished)) return wished;
    const main = snapshot?.defaultBranch;
    if (main && branches.includes(main)) return main;
    return (snapshot && headBranch(snapshot, remote)) || branches[0] || '';
  });
  const [name, setName] = useState(release?.name ?? '');
  const [body, setBody] = useState(release?.body ?? '');
  const [prerelease, setPrerelease] = useState(release?.prerelease ?? false);
  const [latest, setLatest] = useState(true);
  const [busy, setBusy] = useState<'' | 'notes' | 'draft' | 'publish'>('');
  const [error, setError] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const trimmed = tag.trim();
  const state = tagState(trimmed, onGitHub, tags);

  // A local tag may not have been pushed, and someone else may have made this one.
  useEffect(() => {
    if (published) return;
    setOnGitHub(null);
    if (!validTag(trimmed)) return;
    let current = true;
    const timer = setTimeout(() => {
      void api
        .githubHasTag(owner, repo, trimmed)
        .then((found) => {
          if (!current) return;
          setOnGitHub(found);
          setError('');
        })
        .catch((error) => current && setError(errorMessage(error)));
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [owner, repo, trimmed, published]);

  const ready = state === 'github' || (state === 'new' && !!target);
  const making = state === 'new' ? { target } : {};
  async function run<T>(kind: typeof busy, action: () => Promise<T>, done: (result: T) => void) {
    setBusy(kind);
    setError('');
    try {
      done(await action());
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy('');
    }
  }
  const toast = useToast();
  function save(draft: boolean) {
    const text: ReleaseText = {
      tag: trimmed,
      ...making,
      name: name.trim(),
      body,
      draft,
      prerelease,
      // Changing an old release must not make it the latest.
      ...(draft || published ? {} : { latest: latest && !prerelease }),
    };
    void run(
      draft ? 'draft' : 'publish',
      () =>
        api.githubRelease<Release>(
          owner,
          repo,
          release
            ? { action: 'edit', id: release.id, release: text }
            : { action: 'create', release: text },
        ),
      (saved) => {
        toast.success(
          draft
            ? 'Draft saved on GitHub.'
            : published
              ? 'Release updated.'
              : state === 'new'
                ? `Published ${trimmed}. Fetch to get its tag here.`
                : `Published ${trimmed}.`,
        );
        onSaved(saved);
      },
    );
  }
  const writeNotes = () =>
    void run(
      'notes',
      () =>
        api.githubRelease<{ name: string; body: string }>(owner, repo, {
          action: 'notes',
          tag: trimmed,
          ...making,
        }),
      (notes) => {
        setBody((text) => (text.trim() ? `${text.trimEnd()}\n\n${notes.body}` : notes.body));
        setName((text) => text || notes.name);
      },
    );

  return (
    <form
      className={release ? 'pr-form pr-section release-form' : 'github-card pr-form'}
      aria-label={release ? 'Edit release' : 'New release'}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (ready && !busy) save(false);
      }}
    >
      {!release && (
        <strong>
          <Tag size={15} /> New release
        </strong>
      )}
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {!published && (
        <>
          <label>
            Tag
            <input
              ref={field}
              required
              autoComplete="off"
              spellCheck={false}
              placeholder="v1.0.0"
              value={tag}
              disabled={!!busy}
              onChange={(event) => setTag(event.target.value)}
            />
          </label>
          {tags.some((name) => !taken.includes(name)) && (
            <ChoicePicker
              label="Use an existing tag"
              value={tags.includes(trimmed) ? trimmed : ''}
              disabled={!!busy}
              choices={[
                { value: '', label: 'Use an existing tag…', disabled: true },
                ...sortTags(tags)
                  .filter((name) => !taken.includes(name))
                  .slice(0, 50)
                  .map((name) => ({ value: name, label: name })),
              ]}
              onChange={setTag}
            />
          )}
          <p
            className={state === 'invalid' || state === 'local' ? 'pr-blocker' : 'pr-note'}
            role="status"
          >
            {
              {
                empty: 'Choose a tag, or enter a new one.',
                invalid: 'Use a name without spaces or the characters ~ ^ : ? * [ \\.',
                unknown: error ? 'This tag could not be checked.' : 'Checking the tag on GitHub…',
                github: 'GitHub has this tag, and the release will use it.',
                local: `${trimmed} is only on this computer. Push the tag first, or GitHub would make its own.`,
                new: `Publishing creates the tag ${trimmed} on GitHub from this branch:`,
              }[state]
            }
          </p>
          {state === 'new' &&
            (branches.length ? (
              <ChoicePicker
                label="Branch to tag"
                value={target}
                disabled={!!busy}
                choices={branches.map((name) => ({ value: name, label: name }))}
                onChange={setTarget}
              />
            ) : (
              <p className="pr-blocker">Push a branch first, so there is something to release.</p>
            ))}
        </>
      )}
      <label>
        Title
        <input
          ref={published ? field : undefined}
          maxLength={256}
          placeholder={trimmed || 'Release title'}
          value={name}
          disabled={!!busy}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label>
        Release notes
        <SuggestField
          rows={8}
          value={body}
          disabled={!!busy}
          onValue={setBody}
          placeholder="What is new, and what to look out for"
        />
      </label>
      <button
        type="button"
        className="release-notes tint-accent"
        disabled={!!busy || !ready}
        data-tooltip="GitHub lists the pull requests merged since the last release"
        onClick={writeNotes}
      >
        {busy === 'notes' ? <Spinner /> : <Sparkles size={13} />}
        {busy === 'notes' ? 'Writing notes…' : 'Generate notes'}
      </button>
      <label className="pr-draft">
        <input
          type="checkbox"
          checked={prerelease}
          disabled={!!busy}
          onChange={(event) => setPrerelease(event.target.checked)}
        />
        Pre-release, not ready for everyone
      </label>
      {!published && (
        <label className="pr-draft">
          <input
            type="checkbox"
            checked={latest && !prerelease}
            disabled={!!busy || prerelease}
            onChange={(event) => setLatest(event.target.checked)}
          />
          Mark as the latest release
        </label>
      )}
      <div className="button-row">
        <button type="button" disabled={!!busy} onClick={onCancel}>
          Cancel
        </button>
        {!published && (
          <button type="button" disabled={!!busy || !ready} onClick={() => save(true)}>
            {busy === 'draft' && <Spinner />}
            {busy === 'draft' ? 'Saving…' : 'Save draft'}
          </button>
        )}
        <button className="primary" disabled={!!busy || !ready}>
          {busy === 'publish' && <Spinner />}
          {published
            ? busy === 'publish'
              ? 'Saving…'
              : 'Save'
            : busy === 'publish'
              ? 'Publishing…'
              : 'Publish release'}
        </button>
      </div>
    </form>
  );
}
