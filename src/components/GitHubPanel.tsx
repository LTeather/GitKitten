import { ChoicePicker } from './ChoicePicker';
import { useEffect, useRef, useState } from 'react';
import {
  Download,
  GitPullRequest,
  GitPullRequestCreate,
  LockKeyhole,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api';
import type { GitHubRemote, GitHubRepository, PullRequest } from '../github';
import { errorMessage, type Snapshot } from '../types';
import { PullRequestCreate } from './PullRequestCreate';
import { ChecksBadge } from './ChecksBadge';
import { PullRequestDetail } from './PullRequestDetail';

interface Repository {
  id: number;
  full_name: string;
  private: boolean;
  clone_url: string;
  ssh_url: string;
  description: string | null;
}
interface Props {
  path: string;
  /** The open repository, used to create pull requests from its current branch. */
  snapshot?: Snapshot | null;
  /** Signed-in GitHub login, used to avoid reviewing your own pull requests. */
  viewer?: string | null;
  /** The expanded pull request, remembered across panel and app restarts. */
  pullRequest?: number | null;
  onPullRequest?: (number: number | null) => void;
  onClone: (url: string) => void;
  onRefresh: () => Promise<void>;
  onError: (error: string) => void;
  onSettings: () => void;
  /** Changes to open the new pull request form. */
  createRequest?: number;
}

export function GitHubPanel({
  path,
  snapshot,
  viewer = null,
  pullRequest = null,
  onPullRequest,
  onClone,
  onRefresh,
  onError,
  onSettings,
  createRequest = 0,
}: Props) {
  const [tab, setTab] = useState<'repos' | 'pulls'>(path ? 'pulls' : 'repos');
  const [repos, setRepos] = useState<Repository[]>([]);
  const [pulls, setPulls] = useState<PullRequest[]>([]);
  const [remote, setRemote] = useState<GitHubRemote | null>(null);
  const [repository, setRepository] = useState<GitHubRepository | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<number | null>(path ? pullRequest : null);
  const [creating, setCreating] = useState(false);
  const [transport, setTransport] = useState<'https' | 'ssh'>('https');
  const [generation, setGeneration] = useState(0);
  const requestId = useRef(0);
  const reportPull = useRef(onPullRequest);
  reportPull.current = onPullRequest;
  useEffect(() => {
    if (tab === 'pulls') reportPull.current?.(selected);
  }, [tab, selected]);
  const lastCount = useRef(0);
  useEffect(() => {
    if (!createRequest || !path) return;
    setTab('pulls');
    setSelected(null);
    setCreating(true);
  }, [createRequest, path]);

  useEffect(() => {
    const request = ++requestId.current;
    setLoading(true);
    setError('');
    void (async () => {
      try {
        if (tab === 'repos') {
          const result = await api.github<Repository[]>('repos', page);
          if (request !== requestId.current) return;
          lastCount.current = result.length;
          setRepos(result);
        } else if (path) {
          const nextRemote = await api.githubRemote(path);
          if (request !== requestId.current) return;
          setRemote(nextRemote);
          if (nextRemote) {
            const [result, details] = await Promise.all([
              api.github<PullRequest[]>('pulls', page, nextRemote.owner, nextRemote.repo),
              api
                .github<GitHubRepository>('repo', 1, nextRemote.owner, nextRemote.repo)
                .catch(() => null),
            ]);
            if (request !== requestId.current) return;
            lastCount.current = result.length;
            setPulls(result);
            setRepository(details);
          } else {
            setPulls([]);
            setRepository(null);
            lastCount.current = 0;
          }
        }
      } catch (error) {
        if (request === requestId.current) setError(errorMessage(error));
      } finally {
        if (request === requestId.current) setLoading(false);
      }
    })();
    return () => {
      requestId.current++;
    };
  }, [path, tab, page, generation]);

  const changeTab = (tab: 'repos' | 'pulls') => {
    setTab(tab);
    setPage(1);
    setSelected(null);
    setCreating(false);
  };
  const reloadList = () => setGeneration((value) => value + 1);

  function checkout(number: number) {
    if (!remote) return;
    setCheckingOut(true);
    void api
      .checkoutPr(path, remote.remote, number)
      .then(onRefresh)
      .catch((error) => onError(errorMessage(error)))
      .finally(() => setCheckingOut(false));
  }

  return (
    <div className="github-panel">
      <div className="tab-bar">
        <button className={tab === 'repos' ? 'active' : ''} onClick={() => changeTab('repos')}>
          Repositories
        </button>
        <button
          disabled={!path}
          className={tab === 'pulls' ? 'active' : ''}
          onClick={() => changeTab('pulls')}
        >
          Pull requests
        </button>
        <button data-tooltip="Refresh GitHub" aria-label="Refresh GitHub" onClick={reloadList}>
          <RefreshCw size={14} />
        </button>
      </div>
      {error && (
        <div className="notice error">
          <p>{error}</p>
          <button onClick={onSettings}>GitHub settings</button>
        </div>
      )}
      {loading && !(tab === 'pulls' && pulls.length) ? (
        <p className="subtle-empty">Loading from GitHub…</p>
      ) : tab === 'repos' ? (
        <>
          <div className="transport-picker">
            <label>
              Clone with{' '}
              <ChoicePicker
                label="Clone with"
                value={transport}
                choices={[
                  { value: 'https', label: 'HTTPS' },
                  { value: 'ssh', label: 'SSH' },
                ]}
                onChange={(value) => setTransport(value as 'https' | 'ssh')}
              />
            </label>
          </div>
          {repos.map((repo) => (
            <div className="github-card" key={repo.id}>
              <strong>
                {repo.private && <LockKeyhole size={13} />}
                {repo.full_name}
              </strong>
              <p>{repo.description || 'No description'}</p>
              <button onClick={() => onClone(transport === 'ssh' ? repo.ssh_url : repo.clone_url)}>
                <Download size={14} />
                Clone repository
              </button>
            </div>
          ))}
          {!repos.length && !error && (
            <p className="subtle-empty">No accessible repositories found.</p>
          )}
        </>
      ) : (
        <>
          {!remote && !error && (
            <div className="notice">This repository has no supported GitHub.com remote.</div>
          )}
          {remote && snapshot && !creating && (
            <div className="pr-toolbar">
              <button className="primary" onClick={() => setCreating(true)}>
                <GitPullRequestCreate size={14} /> New pull request
              </button>
            </div>
          )}
          {remote && snapshot && creating && (
            <PullRequestCreate
              remote={remote}
              snapshot={snapshot}
              defaultBase={repository?.default_branch || 'main'}
              onCancel={() => setCreating(false)}
              onCreated={(pr) => {
                setCreating(false);
                setPage(1);
                setSelected(pr.number);
                reloadList();
              }}
            />
          )}
          {pulls.map((pr) => (
            <article
              className={`github-card ${selected === pr.number ? 'expanded' : ''}`}
              key={pr.number}
            >
              <button
                className="pr-title"
                aria-expanded={selected === pr.number}
                onClick={() => setSelected(selected === pr.number ? null : pr.number)}
              >
                <GitPullRequest size={16} />
                <strong>{pr.title}</strong>
              </button>
              <p>
                #{pr.number} · {pr.user.login} · {pr.draft ? 'Draft' : 'Open'} ·{' '}
                {new Date(pr.updated_at).toLocaleDateString()}{' '}
                <ChecksBadge remote={remote} sha={pr.head.sha} />
              </p>
              {selected === pr.number && remote && (
                <>
                  <PullRequestDetail
                    remote={remote}
                    repository={repository}
                    number={pr.number}
                    viewer={viewer}
                    onCheckout={() => checkout(pr.number)}
                    onChanged={reloadList}
                    onError={onError}
                  />
                  {checkingOut && <small>Checking out pr/{pr.number}…</small>}
                  <small>
                    Existing pr/{pr.number} branches are preserved; merge fetched updates
                    explicitly.
                  </small>
                </>
              )}
            </article>
          ))}
          {remote && !pulls.length && !error && !loading && (
            <p className="subtle-empty">No open pull requests.</p>
          )}
        </>
      )}
      <div className="pagination">
        <button disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span>Page {page}</span>
        <button disabled={loading || lastCount.current < 50} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}
