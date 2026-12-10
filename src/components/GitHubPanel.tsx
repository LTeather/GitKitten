import { ChoicePicker } from './ChoicePicker';
import { TabHighlight } from './TabHighlight';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestCreate,
  GitPullRequestDraft,
} from 'lucide-react';
import { useChanged } from '../hooks/useChanged';
import { api } from '../api';
import {
  fromSearch,
  pullState,
  type GitHubRemote,
  type GitHubRepository,
  type PullFilter,
  type PullRequest,
} from '../github';
import type { Issue } from '../issues';
import { errorMessage, type Snapshot } from '../types';
import { ActionsPanel } from './ActionsPanel';
import { DateText } from './DateText';
import { IssuesPanel } from './IssuesPanel';
import { ItemCard } from './ItemCard';
import { RefreshIcon } from './Spinner';
import { Pagination } from './Pagination';
import { headBranch, PullRequestCreate, remoteBranches } from './PullRequestCreate';
import { ChecksBadge } from './ChecksBadge';
import { PullRequestDetail, type FinishPull } from './PullRequestDetail';
import { ReleasesPanel } from './ReleasesPanel';
import { SecurityPanel } from './SecurityPanel';

const pullIcons = {
  Open: GitPullRequest,
  Draft: GitPullRequestDraft,
  Merged: GitMerge,
  Closed: GitPullRequestClosed,
};
function PullIcon({ pr }: { pr: PullRequest }) {
  const state = pullState(pr);
  const Icon = pullIcons[state];
  // Only happens to one merged here: others leave the list instead.
  const merged = useChanged(state, (_, now) => now === 'Merged', 900);
  return (
    <span className={`pull-icon${merged ? ' just-merged' : ''}`}>
      <Icon size={15} className={`state-icon ${state.toLowerCase()}`} aria-hidden="true" />
    </span>
  );
}

export type GitHubTab = 'pulls' | 'issues' | 'actions' | 'releases' | 'security';
interface Props {
  path: string;
  /** The open repository, used to create pull requests from its current branch. */
  snapshot?: Snapshot | null;
  /** Signed-in GitHub login, used to avoid reviewing your own pull requests. */
  viewer?: string | null;
  /** The expanded pull request, remembered across panel and app restarts. */
  pullRequest?: number | null;
  onPullRequest?: (number: number | null) => void;
  /** Show the pull request's branch after checking it out. */
  onCheckedOut: () => Promise<void>;
  /** A pull request may have been opened, merged or closed. */
  onPullsChanged?: () => void;
  onError: (error: string) => void;
  onSettings: () => void;
  /** Changes to open the new pull request form. */
  createRequest?: number;
  /** The tab to show; a new object asks for it again. */
  openTab?: { tab: GitHubTab; issue?: number; run?: number };
  /** Start a local branch for an issue. */
  onIssueBranch?: (issue: Issue) => void;
  /** Close an issue with the next commit; absent while amending. */
  onCloseWithCommit?: (issue: Issue) => void;
  /** Catch up with a pull request merged through `remote`. */
  finishPull?: (remote: GitHubRemote) => FinishPull;
  /** Apply a patch to the working files, such as a review's suggested change. */
  onApplyPatch?: (patch: string) => Promise<boolean>;
}

export function GitHubPanel({
  path,
  snapshot,
  viewer = null,
  pullRequest = null,
  onPullRequest,
  onCheckedOut,
  onPullsChanged,
  onError,
  onSettings,
  createRequest = 0,
  openTab,
  onIssueBranch,
  onCloseWithCommit,
  finishPull,
  onApplyPatch,
}: Props) {
  const [tab, setTab] = useState<GitHubTab>(openTab?.tab ?? 'pulls');
  // The issue or run the last request named, as a new object for each request.
  const issueFocus = useMemo(() => (openTab?.issue ? { number: openTab.issue } : null), [openTab]);
  const runFocus = useMemo(() => (openTab?.run ? { id: openTab.run } : null), [openTab]);
  const [pulls, setPulls] = useState<PullRequest[]>([]);
  const [pullFilter, setPullFilter] = useState<'pulls' | 'pulls_closed'>('pulls');
  // What is typed, and what is searched for once typing pauses.
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [who, setWho] = useState<PullFilter['who']>('anyone');
  const filtering = !!search || who !== 'anyone';
  // What the list on screen answers.
  const shownQuery = useRef('');
  const [remote, setRemote] = useState<GitHubRemote | null>(null);
  const [repository, setRepository] = useState<GitHubRepository | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  // Issues and Actions load their own lists.
  const [listLoading, setListLoading] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<number | null>(pullRequest);
  const [creating, setCreating] = useState(false);
  // A pull request merged here stays in view while it is open, to finish up.
  const [merged, setMerged] = useState<PullRequest | null>(null);
  const listed =
    merged && merged.number === selected && !pulls.some((pr) => pr.number === merged.number)
      ? [merged, ...pulls]
      : pulls;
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
    if (openTab && openTab.tab !== tab) changeTab(openTab.tab);
    // Runs only when a tab is asked for, not when the user switches.
  }, [openTab]);
  useEffect(() => {
    if (!createRequest) return;
    setTab('pulls');
    setSelected(null);
    setCreating(true);
  }, [createRequest]);

  useEffect(() => {
    if (text.trim() === search) return;
    const timer = setTimeout(() => {
      setSearch(text.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [text, search]);

  useEffect(() => {
    const request = ++requestId.current;
    const query = JSON.stringify([path, pullFilter, search, who, page]);
    setLoading(true);
    setError('');
    void (async () => {
      try {
        const nextRemote = await api.githubRemote(path);
        if (request !== requestId.current) return;
        setRemote(nextRemote);
        // Issues and Actions load their own lists.
        if (tab !== 'pulls') return;
        if (nextRemote) {
          const [result, details] = await Promise.all([
            filtering
              ? api
                  .githubSearchPulls(
                    nextRemote.owner,
                    nextRemote.repo,
                    { text: search, who, closed: pullFilter === 'pulls_closed' },
                    page,
                  )
                  .then((found) => found.items.map(fromSearch))
              : api.github<PullRequest[]>(pullFilter, page, nextRemote.owner, nextRemote.repo),
            api
              .github<GitHubRepository>('repo', 1, nextRemote.owner, nextRemote.repo)
              .catch(() => null),
          ]);
          if (request !== requestId.current) return;
          shownQuery.current = query;
          lastCount.current = result.length;
          setPulls(result);
          setRepository(details);
        } else {
          setPulls([]);
          setRepository(null);
          lastCount.current = 0;
        }
      } catch (error) {
        if (request !== requestId.current) return;
        setError(errorMessage(error));
        // A failed refresh keeps the list, but another search's results would mislead.
        if (tab === 'pulls' && shownQuery.current !== query) {
          setPulls([]);
          lastCount.current = 0;
        }
      } finally {
        if (request === requestId.current) setLoading(false);
      }
    })();
    return () => {
      requestId.current++;
    };
  }, [path, tab, page, pullFilter, search, who, generation]);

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
  const clearFilters = () => {
    setText('');
    setSearch('');
    setWho('anyone');
  };
  const reloadList = () => {
    setGeneration((value) => value + 1);
    onPullsChanged?.();
  };

  function checkout(number: number) {
    if (!remote) return;
    setCheckingOut(true);
    void api
      .checkoutPr(path, remote.remote, number)
      .then(onCheckedOut)
      .catch((error) => onError(errorMessage(error)))
      .finally(() => setCheckingOut(false));
  }

  return (
    <div className="github-panel">
      <div className="tab-bar">
        <TabHighlight active={tab} />
        <button className={tab === 'pulls' ? 'active' : ''} onClick={() => changeTab('pulls')}>
          Pull requests
        </button>
        <button className={tab === 'issues' ? 'active' : ''} onClick={() => changeTab('issues')}>
          Issues
        </button>
        <button className={tab === 'actions' ? 'active' : ''} onClick={() => changeTab('actions')}>
          Actions
        </button>
        <button
          className={tab === 'releases' ? 'active' : ''}
          onClick={() => changeTab('releases')}
        >
          Releases
        </button>
        <button
          className={tab === 'security' ? 'active' : ''}
          onClick={() => changeTab('security')}
        >
          Security
        </button>
        <button
          data-tooltip="Refresh GitHub"
          aria-label="Refresh GitHub"
          onClick={() => reloadList()}
        >
          <RefreshIcon size={14} busy={loading || (tab !== 'pulls' && listLoading)} />
        </button>
      </div>
      {error && (
        <div className="notice error">
          <p>{error}</p>
          <button onClick={onSettings}>GitHub settings</button>
        </div>
      )}
      {loading && !remote ? (
        <p className="subtle-empty loading-message">Loading from GitHub…</p>
      ) : !remote ? (
        !error && <div className="notice">This repository has no supported GitHub remote.</div>
      ) : tab === 'issues' ? (
        <IssuesPanel
          key={`${remote.owner}/${remote.repo}`}
          remote={remote}
          path={path}
          focus={issueFocus}
          viewer={viewer}
          generation={generation}
          onLoading={setListLoading}
          onError={onError}
          onSettings={onSettings}
          onBranch={onIssueBranch}
          onCloseWithCommit={onCloseWithCommit}
        />
      ) : tab === 'actions' ? (
        <ActionsPanel
          key={`${remote.owner}/${remote.repo}`}
          remote={remote}
          focus={runFocus}
          generation={generation}
          onLoading={setListLoading}
          branches={snapshot ? remoteBranches(snapshot, remote) : []}
          branch={snapshot ? headBranch(snapshot, remote) : null}
          onError={onError}
          onSettings={onSettings}
        />
      ) : tab === 'security' ? (
        <SecurityPanel
          key={`${remote.owner}/${remote.repo}`}
          remote={remote}
          generation={generation}
          onLoading={setListLoading}
          onError={onError}
          onSettings={onSettings}
        />
      ) : tab === 'releases' ? (
        <ReleasesPanel
          key={`${remote.owner}/${remote.repo}`}
          remote={remote}
          snapshot={snapshot ?? null}
          generation={generation}
          onLoading={setListLoading}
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
          <div className="issue-filters" role="search" aria-label="Filter pull requests">
            <input
              type="search"
              aria-label="Search pull requests"
              placeholder="Search pull requests"
              maxLength={200}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <div>
              <ChoicePicker
                label="Whose pull requests"
                value={who}
                choices={[
                  { value: 'anyone', label: 'Everyone’s' },
                  { value: 'mine', label: 'Mine' },
                  { value: 'review', label: 'Needs my review' },
                ]}
                onChange={(value) => {
                  setWho(value as typeof who);
                  setPage(1);
                }}
              />
            </div>
          </div>
          {snapshot && creating && (
            <PullRequestCreate
              remote={remote}
              snapshot={snapshot}
              defaultBase={repository?.default_branch || 'main'}
              onCancel={() => setCreating(false)}
              onCreated={(pr) => {
                setCreating(false);
                clearFilters();
                showPulls('pulls');
                setSelected(pr.number);
                reloadList();
              }}
            />
          )}
          {loading && !listed.length && (
            <p className="subtle-empty loading-message">Loading from GitHub…</p>
          )}
          {listed.map((pr) => (
            <ItemCard
              key={pr.number}
              icon={<PullIcon pr={pr} />}
              title={pr.title}
              open={selected === pr.number}
              onToggle={() => setSelected(selected === pr.number ? null : pr.number)}
              meta={
                <>
                  #{pr.number} · {pr.user.login} ·{' '}
                  {pullState(pr) !== 'Open' && `${pullState(pr)} · `}
                  <DateText value={pr.updated_at} />
                </>
              }
              aside={pr.state !== 'closed' && <ChecksBadge remote={remote} sha={pr.head.sha} />}
            >
              <PullRequestDetail
                remote={remote}
                repository={repository}
                number={pr.number}
                viewer={viewer}
                checkingOut={checkingOut}
                onCheckout={() => checkout(pr.number)}
                onChanged={reloadList}
                onMerged={setMerged}
                finish={finishPull?.(remote)}
                onError={onError}
                localBranch={snapshot?.branch}
                onApplyPatch={onApplyPatch}
              />
            </ItemCard>
          ))}
          {!listed.length && !error && !loading && (
            <p className="subtle-empty">
              {filtering
                ? 'No pull requests match.'
                : pullFilter === 'pulls'
                  ? 'No open pull requests.'
                  : 'No closed pull requests.'}
            </p>
          )}
        </>
      )}
      {tab === 'pulls' && (
        <Pagination page={page} more={lastCount.current >= 50} loading={loading} onPage={setPage} />
      )}
    </div>
  );
}
