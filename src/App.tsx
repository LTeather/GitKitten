import { UpdateBanner, UpdateFooter } from './components/AppUpdates';
import { Modal } from './components/Modal';
import { AccountMenu } from './components/AccountMenu';
import { repositoryName } from './paths';
import { CommandDialog, type Dialog } from './components/CommandDialog';
import { RepositoryToolbar } from './components/RepositoryToolbar';
import { Welcome } from './components/Welcome';
import { CommitInspector } from './components/CommitInspector';
import { CredentialPrompt } from './components/CredentialPrompt';
import { TooltipLayer } from './components/TooltipLayer';
import { useToast } from './components/Toasts';
import { mutationSuccess } from './notifications';
import { loadView, saveView } from './session';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { open, save } from '@tauri-apps/plugin-dialog';
import {
  GitBranch,
  GitCommitHorizontal,
  Github,
  LoaderCircle,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  X,
} from 'lucide-react';
import { api, desktop } from './api';
import { useRepository } from './hooks/useRepository';
import { useGitHubAuth } from './hooks/useGitHubAuth';
import { useDismissMenus } from './hooks/useDismissMenus';
import { useCommitSelection } from './hooks/useCommitSelection';
import { selectableHunks } from './diff';
import { CommitGraph } from './components/CommitGraph';
import { Sidebar } from './components/Sidebar';
import { ChangesPanel } from './components/ChangesPanel';
import { DiffViewer } from './components/DiffViewer';
import { ConflictEditor } from './components/ConflictEditor';
import { GitHubPanel } from './components/GitHubPanel';
import { demoCommits, demoSnapshot } from './demo';
import {
  errorMessage,
  isConflicted,
  type CommitDetails,
  type Diff,
  type Environment,
  type FileSelection,
  type Mutation,
  type Settings,
} from './types';

const initialEnvironment: Environment = {
  settings: { gitExecutable: 'git', githubClientId: '', recentRepositories: [] },
  gitVersion: null,
  gitError: null,
};

export default function App() {
  useDismissMenus();
  const [environment, setEnvironment] = useState(initialEnvironment);
  const [environmentLoaded, setEnvironmentLoaded] = useState(false);
  const toast = useToast();
  // Errors show as toasts; dialogs also show the latest one inline.
  const [error, setError] = useState('');
  const reportError = useCallback(
    (message: string) => {
      toast.error(message);
      setError(message);
    },
    [toast],
  );
  const repo = useRepository(reportError);
  const auth = useGitHubAuth();
  const [demo, setDemo] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [details, setDetails] = useState<CommitDetails | null>(null);
  const [file, setFile] = useState<FileSelection | null>(null);
  const [diff, setDiff] = useState<Diff | null>(null);
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dialogValue, setDialogValue] = useState('');
  const [dialogBusy, setDialogBusy] = useState(false);
  const [githubVisible, setGithubVisible] = useState(false);
  const [pullRequest, setPullRequest] = useState<number | null>(null);
  // A remembered commit to select once its history has loaded.
  const pendingCommit = useRef<string | null>(null);
  const restored = useRef(false);
  const [sidebarWidth, setSidebarWidth] = useState(
    () => Number(localStorage.getItem('gitkitten.sidebar')) || 236,
  );
  const [inspectorWidth, setInspectorWidth] = useState(
    () => Number(localStorage.getItem('gitkitten.inspector')) || 340,
  );
  const detailRequest = useRef(0);
  const diffRequest = useRef(0);
  const snapshot = demo ? demoSnapshot : auth.account ? repo.snapshot : null;
  const commits = demo ? demoCommits : repo.commits;
  const selectedCommit = commits.find((commit) => commit.oid === selected);
  const commitSelection = useCommitSelection(snapshot?.files, snapshot?.root);
  // Hunks of the previewed working file that can be committed one by one.
  const workingHunks = useMemo(
    () =>
      file?.source === 'working' &&
      !file.file.originalPath &&
      diff &&
      !diff.binary &&
      !diff.truncated &&
      !diff.image
        ? selectableHunks(diff.text)
        : null,
    [file, diff],
  );
  const { prune } = commitSelection;
  useEffect(() => {
    if (file?.source === 'working' && diff && !diff.truncated) prune(file.file.path, workingHunks);
  }, [file, diff, workingHunks, prune]);

  useEffect(() => {
    if (!desktop) return;
    void api
      .environment()
      .then((next) => {
        setEnvironment(next);
        setEnvironmentLoaded(true);
      })
      .catch((error) => reportError(errorMessage(error)));
  }, [reportError]);

  useEffect(() => {
    if (!auth.account && !auth.checking) {
      repo.close();
      setGithubVisible(false);
      setDialog((current) => (current?.kind === 'settings' ? current : null));
    }
  }, [auth.account, auth.checking, repo.close]);

  // A stopped merge, rebase or cherry-pick is resolved from the changes panel.
  const operation = snapshot?.operation ?? null;
  useEffect(() => {
    if (!operation) return;
    setSelected(null);
    setGithubVisible(false);
    setDialog((current) => (current?.kind === 'confirm' ? null : current));
  }, [operation]);

  // Close the conflict editor once its file is resolved by any route.
  useEffect(() => {
    if (
      file?.source === 'conflict' &&
      snapshot &&
      !snapshot.files.some((change) => change.path === file.file.path && isConflicted(change))
    )
      setFile(null);
  }, [file, snapshot]);

  // On launch with a remembered GitHub session, reopen the last repository and its view.
  // A sign-in during this run leaves the welcome screen in place.
  useEffect(() => {
    if (!desktop || restored.current || auth.checking) return;
    if (!auth.account || demo || repo.path) {
      restored.current = true;
      return;
    }
    if (!environmentLoaded) return;
    restored.current = true;
    const last = environment.settings.recentRepositories[0];
    if (last) void openRepository(last);
    // openRepository reads current state; this runs once per session.
  }, [environmentLoaded, auth.checking, auth.account, demo, repo.path]);

  useEffect(() => {
    const oid = pendingCommit.current;
    if (!oid || !repo.commits.length) return;
    pendingCommit.current = null;
    if (repo.commits.some((commit) => commit.oid === oid)) setSelected(oid);
  }, [repo.commits]);

  useEffect(() => {
    if (!repo.path || demo || !auth.account) return;
    saveView(repo.path, {
      reference: repo.reference,
      panel: githubVisible ? 'github' : 'changes',
      commit: selected ?? pendingCommit.current,
      pullRequest,
    });
  }, [repo.path, repo.reference, githubVisible, selected, pullRequest, demo, auth.account]);

  // A dialog only shows errors raised while it is open.
  useEffect(() => setError(''), [dialog]);

  function requireAccount() {
    if (auth.account) return true;
    toast.info('Sign in with GitHub before opening, cloning or creating a repository.');
    return false;
  }

  async function persistSettings(settings: Settings) {
    await api.saveSettings(settings);
    setEnvironment(await api.environment());
  }

  async function openRepository(path: string) {
    if (!requireAccount()) return;
    try {
      setDemo(false);
      setSelected(null);
      setFile(null);
      setError('');
      setGithubVisible(false);
      setPullRequest(null);
      pendingCommit.current = null;
      const view = loadView(path);
      const root = await repo.open(path, view?.reference);
      const restore = root && (root === path ? view : loadView(root));
      if (restore) {
        setGithubVisible(restore.panel === 'github');
        setPullRequest(restore.pullRequest);
        pendingCommit.current = restore.commit;
      }
      if (root)
        await persistSettings({
          ...environment.settings,
          recentRepositories: [
            root,
            ...environment.settings.recentRepositories.filter((item) => item !== root),
          ].slice(0, 20),
        });
    } catch (error) {
      reportError(errorMessage(error));
    }
  }

  async function chooseRepository() {
    if (!requireAccount()) return;
    if (!desktop) {
      reportError('Native repository access is available in the desktop app. Run npm run desktop.');
      return;
    }
    const path = await open({ directory: true, multiple: false, title: 'Open a Git repository' });
    if (typeof path === 'string') await openRepository(path);
  }

  async function initializeRepository() {
    if (!requireAccount()) return;
    if (!desktop) return reportError('Run npm run desktop to access your filesystem.');
    const destination = await open({
      directory: true,
      multiple: false,
      title: 'Choose a folder to initialize',
    });
    if (typeof destination !== 'string') return;
    try {
      await api.create(destination);
      await openRepository(destination);
    } catch (error) {
      reportError(errorMessage(error));
    }
  }

  const mutate = async (request: Mutation) => {
    if (demo) {
      toast.info('This is a read-only demo. Open a repository in the desktop app to make changes.');
      return false;
    }
    if (!requireAccount()) return false;
    const done = await repo.mutate(request);
    const message = done && mutationSuccess(request);
    if (message) toast.success(message);
    return done;
  };

  function input(action: string, title: string, placeholder: string) {
    setDialogValue('');
    setDialog({ kind: 'input', action, title, placeholder });
  }
  function confirm(title: string, message: string, request: Mutation) {
    setDialog({ kind: 'confirm', title, message, request });
  }
  function clone(remote = '') {
    if (!requireAccount()) return;
    setDialogValue(remote);
    setDialog({ kind: 'clone', remote });
  }
  function closeDialog() {
    if (dialogBusy) return;
    setDialog(null);
  }

  useEffect(() => {
    const request = ++detailRequest.current;
    setDetails(null);
    setFile(null);
    if (!selected) return;
    if (demo) {
      setDetails({ message: selectedCommit?.subject || '', files: demoSnapshot.files });
      return;
    }
    void api
      .details(repo.path, selected)
      .then((details) => {
        if (request === detailRequest.current) setDetails(details);
      })
      .catch((error) => {
        if (request === detailRequest.current) reportError(errorMessage(error));
      });
  }, [selected, repo.path, demo, reportError]); // selectedCommit is derived from the selected ID.

  useEffect(() => {
    const request = ++diffRequest.current;
    setDiff(null);
    if (!file || file.source === 'conflict') return;
    if (demo) {
      setDiff({
        text: 'diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1,3 +1,4 @@\n # Idle Airways\n-A little airport simulator.\n+A little airport simulator, with room to grow.\n+Watch your next adventure take off.\n ',
        binary: false,
        truncated: false,
      });
      return;
    }
    void api
      .diff(repo.path, file.file.path, file.source, file.oid)
      .then((diff) => {
        if (request === diffRequest.current) setDiff(diff);
      })
      .catch((error) => {
        if (request === diffRequest.current) {
          reportError(errorMessage(error));
          setDiff({ text: errorMessage(error), binary: true, truncated: false });
        }
      });
  }, [file, repo.path, repo.snapshot, demo, reportError]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() === 'o') {
        event.preventDefault();
        void chooseRepository();
      }
      if (event.key.toLowerCase() === 'r') {
        event.preventDefault();
        void repo.refresh();
      }
      if (
        event.key === 'Enter' &&
        (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement)
      ) {
        event.preventDefault();
        event.target.form?.requestSubmit();
      }
      if (event.key.toLowerCase() === 'f') {
        event.preventDefault();
        document.getElementById('history-search')?.focus();
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

  function resize(event: React.PointerEvent, panel: 'sidebar' | 'inspector') {
    const start = event.clientX;
    const width = panel === 'sidebar' ? sidebarWidth : inspectorWidth;
    event.currentTarget.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => {
      const next = Math.max(
        panel === 'sidebar' ? 190 : 290,
        Math.min(
          panel === 'sidebar' ? 360 : 560,
          width + (e.clientX - start) * (panel === 'sidebar' ? 1 : -1),
        ),
      );
      if (panel === 'sidebar') setSidebarWidth(next);
      else setInspectorWidth(next);
      localStorage.setItem(`gitkitten.${panel}`, String(next));
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
  }

  async function submitDialog(event: React.FormEvent) {
    event.preventDefault();
    if (!dialog) return;
    if (!requireAccount()) return;
    setDialogBusy(true);
    try {
      if (dialog.kind === 'clone') {
        if (!desktop) throw new Error('Run npm run desktop to clone repositories.');
        const destination = await save({
          title: 'Choose a new clone destination folder',
          defaultPath: repositoryName(dialogValue).replace(/\.git$/, ''),
        });
        if (!destination) return;
        await api.create(destination, dialogValue);
        await openRepository(destination);
        setDialog(null);
      } else if (dialog.kind === 'input' || dialog.kind === 'confirm') {
        const success = await mutate(
          dialog.kind === 'input' ? { action: dialog.action, value: dialogValue } : dialog.request,
        );
        if (success) setDialog(null);
      }
    } catch (error) {
      reportError(errorMessage(error));
    } finally {
      setDialogBusy(false);
    }
  }

  return (
    <div
      className="app-shell"
      style={
        {
          '--sidebar-width': `${sidebarWidth}px`,
          '--inspector-width': `${inspectorWidth}px`,
        } as React.CSSProperties
      }
    >
      <header className="app-header">
        <div className="brand">
          <img src="/brand/gitkitten-logo.png" alt="GitKitten" />
          <span>
            Git<span>Kitten</span>
          </span>
        </div>
        <div className="header-right">
          {demo && <span className="demo-badge">READ-ONLY DEMO</span>}
          {auth.account ? (
            <AccountMenu
              account={auth.account}
              onSettings={() => setDialog({ kind: 'settings' })}
              onSignOut={auth.signOut}
            />
          ) : (
            <button
              title="Settings"
              disabled={!desktop}
              onClick={() => setDialog({ kind: 'settings' })}
            >
              <SettingsIcon size={18} />
            </button>
          )}
        </div>
      </header>
      <UpdateBanner />
      {environment.gitError && (
        <div className="notice">
          {environment.gitError.message}
          <button onClick={() => setDialog({ kind: 'settings' })}>Configure Git</button>
        </div>
      )}
      {snapshot ? (
        <>
          <RepositoryToolbar
            key={snapshot.root}
            snapshot={snapshot}
            recentRepositories={environment.settings.recentRepositories}
            busy={!!repo.busy || demo}
            onOpen={chooseRepository}
            onClone={() => clone()}
            onRecent={openRepository}
            onMutate={mutate}
            onInput={input}
            onConfirm={confirm}
          />
          <main className="workspace">
            <Sidebar
              snapshot={snapshot}
              reference={repo.reference}
              busy={!!repo.busy || demo}
              onReference={repo.setReference}
              onMutate={mutate}
              onInput={input}
              onConfirm={confirm}
              onGitHub={() => setGithubVisible(true)}
            />
            <div
              role="separator"
              aria-label="Resize sidebar"
              className="resize-handle"
              onPointerDown={(event) => resize(event, 'sidebar')}
            />
            <section className="center-panel">
              <div className="history-toolbar">
                <div className="history-title">
                  <GitCommitHorizontal size={18} />
                  <h2>
                    {repo.reference
                      ? repo.reference.replace(/^refs\/(heads|remotes|tags)\//, '')
                      : 'Commit history'}
                  </h2>
                </div>
                <div className="search-input">
                  <Search size={14} />
                  <input
                    id="history-search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Find a commit…"
                    aria-label="Find a commit"
                  />
                  <kbd>⌘ F</kbd>
                </div>
                <button
                  title="Refresh repository"
                  disabled={repo.loading || demo}
                  onClick={() => void repo.refresh()}
                >
                  <RefreshCw className={repo.loading ? 'spinning' : ''} size={15} />
                </button>
              </div>
              <div className="working-tree-row">
                <button
                  onClick={() => {
                    setSelected(null);
                    setFile(null);
                    setGithubVisible(false);
                  }}
                >
                  <span className="working-node" />
                  <div>
                    <strong>Working tree</strong>
                    <span>
                      {snapshot.files.length
                        ? `${snapshot.files.length} changed files · ready for your next commit`
                        : 'All changes committed. A good place to be.'}
                    </span>
                  </div>
                  <span className="badge">{snapshot.files.length}</span>
                </button>
              </div>
              <CommitGraph
                commits={commits}
                references={snapshot.references}
                selected={selected}
                onSelect={(oid) => {
                  setSelected(oid);
                  setGithubVisible(false);
                }}
                hasMore={!demo && repo.hasMore}
                onLoadMore={repo.loadMore}
                loading={repo.loading}
                query={query}
              />
              {file?.source === 'conflict' ? (
                <ConflictEditor
                  key={file.file.path}
                  path={file.file.path}
                  busy={!!repo.busy || demo}
                  load={() =>
                    demo
                      ? Promise.reject(new Error('Conflicts are not part of the read-only demo.'))
                      : api.conflictFile(repo.path, file.file.path)
                  }
                  onMutate={mutate}
                  onConfirm={confirm}
                  onClose={() => setFile(null)}
                />
              ) : (
                file && (
                  <DiffViewer
                    selection={file}
                    counts={
                      file.source === 'commit'
                        ? file.file
                        : snapshot.files.find((change) => change.path === file.file.path)
                    }
                    diff={diff}
                    hunkChoice={
                      workingHunks && {
                        hunks: workingHunks,
                        isIncluded: (hunk) =>
                          commitSelection.selected.has(file.file.path) &&
                          !commitSelection.excluded[file.file.path]?.includes(hunk),
                        onToggle: (hunk) =>
                          commitSelection.toggleHunk(file.file.path, hunk, workingHunks),
                        disabled: !!repo.busy || demo || !!snapshot.operation,
                      }
                    }
                    onClose={() => setFile(null)}
                  />
                )
              )}
            </section>
            <div
              role="separator"
              aria-label="Resize inspector"
              className="resize-handle"
              onPointerDown={(event) => resize(event, 'inspector')}
            />
            <aside className="inspector">
              {githubVisible ? (
                <>
                  <div className="inspector-title">
                    <Github size={16} />
                    <h3>GitHub</h3>
                    <button aria-label="Close GitHub panel" onClick={() => setGithubVisible(false)}>
                      <X size={16} />
                    </button>
                  </div>
                  {desktop ? (
                    <GitHubPanel
                      path={repo.path}
                      snapshot={repo.snapshot}
                      viewer={auth.account?.login ?? null}
                      pullRequest={pullRequest}
                      onPullRequest={setPullRequest}
                      onClone={clone}
                      onRefresh={repo.refresh}
                      onError={reportError}
                      onSettings={() => setDialog({ kind: 'settings' })}
                    />
                  ) : (
                    <p className="subtle-empty">GitHub is available in the desktop app.</p>
                  )}
                </>
              ) : selectedCommit ? (
                <CommitInspector
                  commit={selectedCommit}
                  details={details}
                  branch={snapshot.branch}
                  cherryPickBlocked={
                    repo.busy || demo
                      ? 'Unavailable while busy or in the read-only demo'
                      : snapshot.operation
                        ? `Finish the ${snapshot.operation} in progress first`
                        : selectedCommit.parents.length > 1
                          ? 'Merge commits cannot be cherry-picked'
                          : snapshot.references.some(
                                (ref) => ref.current && ref.oid === selectedCommit.oid,
                              )
                            ? 'This commit is already the tip of the current branch'
                            : null
                  }
                  onCherryPick={() =>
                    confirm(
                      'Cherry-pick commit?',
                      `Apply ${selectedCommit.oid.slice(0, 8)} “${selectedCommit.subject}” as a new commit on ${snapshot.branch}? If it conflicts, resolve the files and continue, or abort.`,
                      { action: 'cherry_pick', value: selectedCommit.oid },
                    )
                  }
                  onFile={setFile}
                  onClose={() => setSelected(null)}
                />
              ) : (
                <ChangesPanel
                  key={snapshot.root}
                  snapshot={snapshot}
                  selection={commitSelection}
                  selectedPath={file?.file.path}
                  avatarUrl={auth.account?.avatarUrl}
                  busy={!!repo.busy || demo}
                  onFile={setFile}
                  onMutate={mutate}
                  onConfirm={confirm}
                />
              )}
            </aside>
          </main>
        </>
      ) : (
        <Welcome
          auth={auth}
          recentRepositories={environment.settings.recentRepositories}
          onOpen={chooseRepository}
          onClone={() => clone()}
          onInitialize={initializeRepository}
          onDemo={() => setDemo(true)}
          onRecent={openRepository}
          onGitHub={() => setGithubVisible(true)}
        />
      )}
      {!snapshot && githubVisible && desktop && (
        <Modal title="GitHub repositories" onClose={() => setGithubVisible(false)}>
          <GitHubPanel
            path=""
            onClone={(url) => {
              setGithubVisible(false);
              clone(url);
            }}
            onRefresh={repo.refresh}
            onError={reportError}
            onSettings={() => {
              setGithubVisible(false);
              setDialog({ kind: 'settings' });
            }}
          />
        </Modal>
      )}
      <footer className="status-bar">
        <span>
          {repo.busy || dialogBusy ? (
            <>
              <LoaderCircle className="spinning" size={12} />
              {repo.busy || 'Working'}…
            </>
          ) : null}
        </span>
        <span>
          {snapshot && (
            <>
              <GitBranch size={12} />
              {snapshot.branch}
              <span className="status-separator">|</span>↑{snapshot.ahead} ↓{snapshot.behind}
            </>
          )}
          <UpdateFooter busy={!!repo.busy || dialogBusy} />
          <span className="status-separator">|</span>GitKitten 0.1.0
        </span>
      </footer>
      {dialog && (
        <CommandDialog
          dialog={dialog}
          settings={environment.settings}
          auth={auth}
          gitVersion={environment.gitVersion}
          dialogValue={dialogValue}
          dialogBusy={dialogBusy}
          operationBusy={!!repo.busy}
          remotes={snapshot?.remotes}
          error={error}
          onSaveSettings={persistSettings}
          onError={reportError}
          onClose={closeDialog}
          onSubmit={submitDialog}
          onValue={setDialogValue}
        />
      )}
      <CredentialPrompt onError={reportError} />
      <TooltipLayer />
    </div>
  );
}
