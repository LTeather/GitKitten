import { ChoicePicker } from './ChoicePicker';
import { TabHighlight } from './TabHighlight';
import { useEffect, useRef, useState } from 'react';
import {
  Download,
  GitPullRequest,
  GitPullRequestCreate,
  LockKeyhole,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api';
import { pullState, type GitHubRemote, type GitHubRepository, type PullRequest } from '../github';
import type { Issue } from '../issues';
import { errorMessage, type Snapshot } from '../types';
import { ActionsPanel } from './ActionsPanel';
import { DateText } from './DateText';
import { IssuesPanel } from './IssuesPanel';
import { Pagination } from './Pagination';
import { headBranch, PullRequestCreate, remoteBranches } from './PullRequestCreate';
import { ChecksBadge } from './ChecksBadge';
import { PullRequestDetail, type FinishPull } from './PullRequestDetail';

interface Repository {
  id: number;
  full_name: string;
  private: boolean;
  clone_url: string;
  ssh_url: string;
  description: string | null;
}
export type GitHubTab = 'repos' | 'pulls' | 'issues' | 'actions';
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
  /** The tab to show; a new object asks for it again. */
  openTab?: { tab: GitHubTab };
  /** Start a local branch for an issue. */
  onIssueBranch?: (issue: Issue) => void;
  /** Close an issue with the next commit; absent while amending. */
  onCloseWithCommit?: (issue: Issue) => void;
  /** Catch up with a pull request merged through `remote`. */
  finishPull?: (remote: GitHubRemote) => FinishPull;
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
  openTab,
  onIssueBranch,
  onCloseWithCommit,
  finishPull,
}: Props) {
  const [tab, setTab] = useState<GitHubTab>(path ? (openTab?.tab ?? 'pulls') : 'repos');
  const [repos, setRepos] = useState<Repository[]>([]);
  const [pulls, setPulls] = useState<PullRequest[]>([]);
  const [pullFilter, setPullFilter] = useState<'pulls' | 'pulls_closed'>('pulls');
  const [remote, setRemote] = useState<GitHubRemote | null>(null);
  const [repository, setRepository] = useState<GitHubRepository | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<number | null>(path ? pullRequest : null);
  const [creating, setCreating] = useState(false);
  // A pull request merged here stays in view while it is open, to finish up.
  const [merged, setMerged] = useState<PullRequest | null>(null);
  const listed =
    merged && merged.number === selected && !pulls.some((pr) => pr.number === merged.number)
      ? [merged, ...pulls]
      : pulls;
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
    // Asking for the tab already shown keeps what is open in it.
    if (openTab && path && openTab.tab !== tab) changeTab(openTab.tab);
    // Runs only when a tab is asked for, not when the user switches.
  }, [openTab]);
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
          // Issues and Actions load their own lists.
          if (tab !== 'pulls') return;
          if (nextRemote) {
            const [result, details] = await Promise.all([
              api.github<PullRequest[]>(pullFilter, page, nextRemote.owner, nextRemote.repo),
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
  }, [path, tab, page, pullFilter, generation]);

  const changeTab = (tab: GitHubTab) => {
    setTab(tab);
    setPage(1);
    setSelected(null);
    setCreating(false);
  };
  const showPulls = (filter: typeof pullFilter) => {
    if (filter !== pullFilter) setPulls([]);
    setPullFilter(filter);
    setPage(1);
    setSelected(null);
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
        <TabHighlight active={`${tab} ${!!path}`} />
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
        {path && (
          <>
            <button
              className={tab === 'issues' ? 'active' : ''}
              onClick={() => changeTab('issues')}
            >
              Issues
            </button>
            <button
              className={tab === 'actions' ? 'active' : ''}
              onClick={() => changeTab('actions')}
            >
              Actions
            </button>
          </>
        )}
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
      {loading && !(tab === 'pulls' ? pulls.length : tab !== 'repos' && remote) ? (
        <p className="subtle-empty loading-message">Loading from GitHub…</p>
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
      ) : !remote ? (
        !error && <div className="notice">This repository has no supported GitHub remote.</div>
      ) : tab === 'issues' ? (
        <IssuesPanel
          key={`${remote.owner}/${remote.repo}`}
          remote={remote}
          generation={generation}
          onError={onError}
          onSettings={onSettings}
          onBranch={onIssueBranch}
          onCloseWithCommit={onCloseWithCommit}
        />
      ) : tab === 'actions' ? (
        <ActionsPanel
          key={`${remote.owner}/${remote.repo}`}
          remote={remote}
          generation={generation}
          branches={snapshot ? remoteBranches(snapshot, remote) : []}
          branch={snapshot ? headBranch(snapshot, remote) : null}
          onError={onError}
          onSettings={onSettings}
        />
      ) : (
        <>
          <div className="pr-toolbar issue-toolbar">
            <ChoicePicker
              label="Show pull requests"
              value={pullFilter}
              choices={[
                { value: 'pulls', label: 'Open' },
                { value: 'pulls_closed', label: 'Closed' },
              ]}
              onChange={(value) => showPulls(value as typeof pullFilter)}
            />
            {snapshot && !creating && (
              <button className="primary" onClick={() => setCreating(true)}>
                <GitPullRequestCreate size={14} /> New pull request
              </button>
            )}
          </div>
          {snapshot && creating && (
            <PullRequestCreate
              remote={remote}
              snapshot={snapshot}
              defaultBase={repository?.default_branch || 'main'}
              onCancel={() => setCreating(false)}
              onCreated={(pr) => {
                setCreating(false);
                showPulls('pulls');
                setSelected(pr.number);
                reloadList();
              }}
            />
          )}
          {listed.map((pr) => (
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
                #{pr.number} · {pr.user.login} · {pullState(pr)} ·{' '}
                <DateText value={pr.updated_at} />{' '}
                {pr.state !== 'closed' && <ChecksBadge remote={remote} sha={pr.head.sha} />}
              </p>
              {selected === pr.number && (
                <>
                  <PullRequestDetail
                    remote={remote}
                    repository={repository}
                    number={pr.number}
                    viewer={viewer}
                    onCheckout={() => checkout(pr.number)}
                    onChanged={reloadList}
                    onMerged={setMerged}
                    finish={finishPull?.(remote)}
                    onError={onError}
                  />
                  {checkingOut && <small>Checking out pr/{pr.number}…</small>}
                  {pullState(pr) !== 'Merged' && (
                    <small>
                      Existing pr/{pr.number} branches are preserved; merge fetched updates
                      explicitly.
                    </small>
                  )}
                </>
              )}
            </article>
          ))}
          {!listed.length && !error && !loading && (
            <p className="subtle-empty">
              {pullFilter === 'pulls' ? 'No open pull requests.' : 'No closed pull requests.'}
            </p>
          )}
        </>
      )}
      {(tab === 'repos' || tab === 'pulls') && (
        <Pagination page={page} more={lastCount.current >= 50} loading={loading} onPage={setPage} />
      )}
    </div>
  );
}
