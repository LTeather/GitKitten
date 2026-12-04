import { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, GitPullRequest, LockKeyhole, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { errorMessage } from '../types';

interface Repository {
  id: number;
  full_name: string;
  private: boolean;
  clone_url: string;
  ssh_url: string;
  description: string | null;
}
interface PullRequest {
  number: number;
  title: string;
  html_url: string;
  body: string | null;
  draft: boolean;
  mergeable_state?: string;
  head: { ref: string };
  user: { login: string };
  updated_at: string;
}
interface Remote {
  owner: string;
  repo: string;
  remote: string;
}
interface Props {
  path: string;
  onClone: (url: string) => void;
  onRefresh: () => Promise<void>;
  onError: (error: string) => void;
  onSettings: () => void;
}

export function GitHubPanel({ path, onClone, onRefresh, onError, onSettings }: Props) {
  const [tab, setTab] = useState<'repos' | 'pulls'>(path ? 'pulls' : 'repos');
  const [repos, setRepos] = useState<Repository[]>([]);
  const [pulls, setPulls] = useState<PullRequest[]>([]);
  const [remote, setRemote] = useState<Remote | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [transport, setTransport] = useState<'https' | 'ssh'>('https');
  const [generation, setGeneration] = useState(0);
  const requestId = useRef(0);
  const lastCount = useRef(0);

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
            const result = await api.github<PullRequest[]>(
              'pulls',
              page,
              nextRemote.owner,
              nextRemote.repo,
            );
            if (request !== requestId.current) return;
            lastCount.current = result.length;
            setPulls(result);
          } else {
            setPulls([]);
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
  };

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
        <button title="Refresh GitHub" onClick={() => setGeneration((value) => value + 1)}>
          <RefreshCw size={14} />
        </button>
      </div>
      {error && (
        <div className="notice error">
          <p>{error}</p>
          <button onClick={onSettings}>GitHub settings</button>
        </div>
      )}
      {loading ? (
        <p className="subtle-empty">Loading from GitHub…</p>
      ) : tab === 'repos' ? (
        <>
          <div className="transport-picker">
            <label>
              Clone with{' '}
              <select
                value={transport}
                onChange={(e) => setTransport(e.target.value as 'https' | 'ssh')}
              >
                <option value="https">HTTPS</option>
                <option value="ssh">SSH</option>
              </select>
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
          {pulls.map((pr) => (
            <article className="github-card" key={pr.number}>
              <button
                className="pr-title"
                onClick={() => setSelected(selected === pr.number ? null : pr.number)}
              >
                <GitPullRequest size={16} />
                <strong>{pr.title}</strong>
              </button>
              <p>
                #{pr.number} · {pr.user.login} · {pr.draft ? 'Draft' : 'Open'} ·{' '}
                {new Date(pr.updated_at).toLocaleDateString()}
              </p>
              {selected === pr.number && (
                <>
                  <p className="pr-body">{pr.body || 'No description provided.'}</p>
                  <p>
                    Branch: <code>{pr.head.ref}</code>
                  </p>
                  <div className="button-row">
                    <button
                      disabled={loading}
                      onClick={() => {
                        setLoading(true);
                        void api
                          .checkoutPr(path, remote!.remote, pr.number)
                          .then(onRefresh)
                          .catch((error) => onError(errorMessage(error)))
                          .finally(() => setLoading(false));
                      }}
                    >
                      Check out PR
                    </button>
                    <button
                      onClick={() =>
                        void api.openUrl(pr.html_url).catch((error) => onError(errorMessage(error)))
                      }
                    >
                      <ExternalLink size={13} />
                      Review
                    </button>
                  </div>
                  <small>
                    Existing pr/{pr.number} branches are preserved; merge fetched updates
                    explicitly.
                  </small>
                </>
              )}
            </article>
          ))}
          {remote && !pulls.length && !error && (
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
