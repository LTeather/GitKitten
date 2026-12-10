import { UpdateBanner, UpdatePopup } from './components/AppUpdates';
import { StatusBar } from './components/StatusBar';
import { StashDialog } from './components/StashDialog';
import { Modal } from './components/Modal';
import { KeyboardShortcuts } from './components/KeyboardShortcuts';
import { availableActions, runAction, useMenuActions, useMenuEvents } from './appMenu';
import {
  isTyping,
  matchesShortcut,
  shortcutKeys,
  shortcutsBlocked,
  type shortcuts,
} from './shortcuts';
import { paletteActions, type PaletteItem } from './palette';
import { CommandPalette } from './components/CommandPalette';
import { CleanupDialog } from './components/CleanupDialog';
import { RecoverDialog } from './components/RecoverDialog';
import { InsightsDialog } from './components/InsightsDialog';
import { FolderDrop } from './components/FolderDrop';
import { CodeDisplayContext, codeDisplay } from './codeDisplay';
import {
  moveBranchPin,
  movePins,
  moveRepositoryPin,
  pinnedFirst,
  toggleBranchPin,
  toggleRepositoryPin,
  usePins,
} from './pins';
import { branchPlaces, mergedBranches, type GitHubRemote } from './github';
import type { FinishPull } from './components/PullRequestDetail';
import { SWITCHES, switchableBranches, switchRequest as switchTo } from './branches';
import { blockedByChanges } from './gitErrors';
import { recordFetch } from './sync';
import { AccountMenu } from './components/AccountMenu';
import { InboxButton } from './components/InboxButton';
import type { InboxItem } from './inbox';
import { CommandDialog, type Dialog } from './components/CommandDialog';
import { RepositoryToolbar } from './components/RepositoryToolbar';
import { RepositoryChecks } from './components/RepositoryChecks';
import { useBranchPolicy } from './hooks/useBranchPolicy';
import { policyLabels, warnForProtected } from './branchPolicy';
import { Welcome } from './components/Welcome';
import { TabHighlight } from './components/TabHighlight';
import { useChanged } from './hooks/useChanged';
import { OpeningFrame } from './components/OpeningFrame';
import { LaunchScreen } from './components/LaunchScreen';
import { CommitInspector } from './components/CommitInspector';
import { CredentialPrompt } from './components/CredentialPrompt';
import { QuitDialog } from './components/QuitDialog';
import { NewRepositoryDialog } from './components/NewRepositoryDialog';
import { Suggestions } from './components/SuggestField';
import { TooltipLayer } from './components/TooltipLayer';
import { HistoryFilters, NO_CHOICE, type FilterChoice } from './components/HistoryFilters';
import { sinceDate, type HistoryFilter } from './historyFilter';
import { useToast } from './components/Toasts';
import { mutationProgress, mutationSuccess, shortName, trashName } from './notifications';
import { addPendingTag, pendingTags, removePendingTags } from './pendingTags';
import { loadView, saveView } from './session';
import { repositoryName } from './paths';
import { normalizeAppearance, stepZoom, useAppearance } from './appearance';
import { SettingsStore } from './settingsStore';
import { MOTION_BASE, play } from './motion';
import { showCopied } from './copied';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import {
  GitCommitHorizontal,
  Keyboard,
  Github,
  ListFilter,
  Search,
  Settings as SettingsIcon,
  Undo2,
  X,
} from 'lucide-react';
import { api, desktop } from './api';
import { TRANSFERS, useRepository } from './hooks/useRepository';
import { sameDiff } from './historyIndex';
import { useGitHubAuth } from './hooks/useGitHubAuth';
import { useRemoteStatus } from './hooks/useRemoteStatus';
import { useVisits } from './hooks/useVisits';
import type { Place, Reveal } from './visits';
import { alertKinds, useAlerts } from './hooks/useAlerts';
import { useDismissMenus } from './hooks/useDismissMenus';
import { chosenChanges, useCommitSelection } from './hooks/useCommitSelection';
import { selectableHunks, type LineExclusions } from './diff';
import { useAuthorAvatars } from './hooks/useAuthorAvatars';
import { CloneDialog } from './components/CloneDialog';
import { RemotesDialog } from './components/RemotesDialog';
import { RewordDialog } from './components/RewordDialog';
import { TagDialog } from './components/TagDialog';
import { DeleteBranchDialog } from './components/DeleteBranchDialog';
import type { RemoteCopy } from './branchDeletion';
import { PatchDialog } from './components/PatchDialog';
import { BisectBar } from './components/BisectBar';
import { RewriteDialog } from './components/RewriteDialog';
import { PublishRepositoryDialog } from './components/PublishRepositoryDialog';
import { draggedOids, type CommitDrag, type DragPayload } from './dragging';
import { CompareView } from './components/CompareView';
import { LinkedDialog } from './components/LinkedDialog';
import { BlameView } from './components/BlameView';
import { editorName } from './editors';
import { CommitGraph } from './components/CommitGraph';
import { Sidebar } from './components/Sidebar';
import { ChangesPanel } from './components/ChangesPanel';
import { DiffViewer } from './components/DiffViewer';
import { ActivityDialog } from './components/ActivityDialog';
import { useWorkspaces, WorkspaceDialog } from './components/WorkspaceDialog';
import { ConflictEditor } from './components/ConflictEditor';
import { GitHubPanel, type GitHubTab } from './components/GitHubPanel';
import { issueBranch } from './issues';
import { hideRemote, showAll, toggleHidden, useHiddenRefs } from './hiddenRefs';
import {
  closeIssue,
  emptyDraft,
  loadDrafts,
  loadMessage,
  restoreMessage,
  saveDrafts,
  type CommitDraft,
} from './commitDraft';
import { clearReviews } from './reviewDraft';
import { takePlainStart } from './components/CrashScreen';
import { inSandbox } from './sandbox/flag';
import { ContextMenu, useContextMenu } from './components/ContextMenu';
import {
  commitMenu,
  isPushed,
  pickedMenu,
  refMenu,
  repositoryMenu,
  rewriteRange,
  undoBlocker,
  type MenuActions,
} from './menus';
import {
  capitalize,
  errorMessage,
  repositoryMissing,
  isCancelled,
  isConflicted,
  shortRef,
  type Appearance,
  type Commit,
  type ComparisonTarget,
  type CommitDetails,
  type Diff,
  type Environment,
  type FileSelection,
  type Mutation,
  type Reference,
  type Snapshot,
  type Settings,
  type StarterFiles,
} from './types';
import { RefreshIcon, Spinner } from './components/Spinner';
import { CherryPickDialog } from './components/CherryPickDialog';
import { branchSwitch, findClone, type OpenRequest } from './openRequests';
import { displayPath } from './paths';

/** How long the browser sandbox shows the launch screen on first load. */
const SANDBOX_LAUNCH_MS = 1000;

const initialEnvironment: Environment = {
  settings: {
    gitExecutable: 'git',
    githubClientId: '',
    recentRepositories: [],
    ...normalizeAppearance({}),
  },
  gitVersion: null,
  gitError: null,
};

const PROJECT_URL = 'https://github.com/LTeather/GitKitten';

export default function App() {
  useDismissMenus();
  useMenuEvents();
  const [environment, setEnvironment] = useState(initialEnvironment);
  const settingsStore = useRef<SettingsStore | null>(null);
  settingsStore.current ??= new SettingsStore(
    initialEnvironment.settings,
    api.saveSettings,
    (settings) => setEnvironment((current) => ({ ...current, settings })),
  );
  const [appearancePreview, setAppearancePreview] = useState<Appearance | null>(null);
  const appearance = appearancePreview ?? environment.settings;
  useAppearance(appearance);
  const { codeSize, wrapLines, splitDiff } = appearance;
  const code = useMemo(
    () =>
      codeDisplay({ codeSize, wrapLines, splitDiff }, (split) =>
        // Display choices save on their own, apart from unsaved Git settings.
        settingsStore.current!.update({ splitDiff: split }).catch((error) => {
          reportError(`Could not save the diff layout: ${errorMessage(error)}`);
          throw error;
        }),
      ),
    [codeSize, wrapLines, splitDiff],
  );
  const [environmentLoaded, setEnvironmentLoaded] = useState(false);
  const toast = useToast();
  const menus = useContextMenu();
  const chosenEditor = editorName(environment.settings.editor, environment.settings.editorPath);
  // Errors show as toasts; dialogs also show the latest one inline.
  const [error, setError] = useState('');
  const reportError = useCallback(
    (message: string) => {
      toast.error(message);
      setError(message);
    },
    [toast],
  );
  const reportCancelled = useCallback(
    (action: string) => toast.info(`${capitalize(action)} cancelled.`),
    [toast],
  );
  // A pull that local changes stopped, offered again with them carried along.
  const [blockedPull, setBlockedPull] = useState<Mutation | null>(null);
  const offerCarry = useCallback((request: Mutation, message: string) => {
    const blocked =
      ['pull', 'pull_ff_only'].includes(request.action) &&
      !request.changes &&
      blockedByChanges(message);
    if (blocked) setBlockedPull(request);
    return blocked;
  }, []);
  const repo = useRepository(reportError, reportCancelled, offerCarry);
  // Unfinished commit messages by repository. They outlive a restart, not signing out.
  const [drafts, setDrafts] = useState(() => (inSandbox() ? {} : loadDrafts()));
  const auth = useGitHubAuth(() => {
    setDrafts({});
    clearReviews();
  });
  const remoteStatus = useRemoteStatus({
    enabled: !!auth.account && desktop,
    current: repo.path,
    projects: environment.settings.recentRepositories,
    busy: !!repo.busy,
    refresh: repo.refresh,
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [details, setDetails] = useState<CommitDetails | null>(null);
  const [file, setFile] = useState<FileSelection | null>(null);
  const [diff, setDiff] = useState<Diff | null>(null);
  const [diffOptions, setDiffOptions] = useState({ context: 3, ignoreWhitespace: false });
  const [activityOpen, setActivityOpen] = useState(false);
  const [workspacesOpen, setWorkspacesOpen] = useState(false);
  const [workspaceLayout, setWorkspaceLayout] = useWorkspaces();
  useEffect(
    () => setDiffOptions({ context: 3, ignoreWhitespace: false }),
    [file?.file.path, file?.source, file?.oid, repo.path],
  );
  const [query, setQuery] = useState('');
  // Enter and Shift+Enter in the history search step between matches.
  const [findStep, setFindStep] = useState<{ by: 1 | -1 } | null>(null);
  const [filtersShown, setFiltersShown] = useState(false);
  const [filterChoice, setFilterChoice] = useState<FilterChoice>(NO_CHOICE);
  const historyFilter = useMemo<HistoryFilter>(
    () => ({
      author: filterChoice.author || undefined,
      since: sinceDate(filterChoice.days),
    }),
    [filterChoice],
  );
  const filtered = !!(filterChoice.author || filterChoice.days);
  const [selectedStash, setSelectedStash] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dialogValue, setDialogValue] = useState('');
  const [dialogBusy, setDialogBusy] = useState(false);
  const [githubVisible, setGithubVisible] = useState(false);
  const [githubTab, setGithubTab] = useState<{ tab: GitHubTab; issue?: number; run?: number }>({
    tab: 'pulls',
  });
  const [pullRequest, setPullRequest] = useState<number | null>(null);
  // Bumped when a link opens a pull request, so the panel starts from it.
  const [pullLinks, setPullLinks] = useState(0);
  // Bumped when pull requests may have changed, so the toolbar looks again.
  const [pullsVersion, setPullsVersion] = useState(0);
  // A folder or link GitKitten was asked to open, until it can be followed.
  const [openRequest, setOpenRequest] = useState<OpenRequest | null>(null);
  // A remembered commit to select once its history has loaded.
  const pendingCommit = useRef<string | null>(null);
  const restored = useRef(false);
  // While the desktop app restores the last repository, a loading screen stands in
  // for the welcome screen so a returning session never flashes it.
  const [launching, setLaunching] = useState(desktop);
  // The browser sandbox also holds the launch screen briefly on first load, as a preview.
  const [sandboxHold, setSandboxHold] = useState(inSandbox);
  useEffect(() => {
    if (!sandboxHold) return;
    const timer = window.setTimeout(() => setSandboxHold(false), SANDBOX_LAUNCH_MS);
    return () => window.clearTimeout(timer);
  }, [sandboxHold]);
  const [sidebarTab, setSidebarTab] = useState<'changes' | 'branches'>('changes');
  // Signing out closes the open repository, so the account menu asks first.
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [remotesOpen, setRemotesOpen] = useState(false);
  const [rewording, setRewording] = useState<Commit | null>(null);
  // Commits to copy to a branch the user chooses, oldest first.
  const [cherryPicking, setCherryPicking] = useState<{
    commits: Commit[];
    /** A branch already chosen, as when a commit is dropped on it. */
    branch?: string;
  } | null>(null);
  const [deleting, setDeleting] = useState<{ branch: Reference; snapshot: Snapshot } | null>(null);
  const [tagging, setTagging] = useState<{ title: string; base?: string } | null>(null);
  const [patching, setPatching] = useState(false);
  // Commits picked with Ctrl/Shift-click in the graph.
  const [picked, setPicked] = useState<string[]>([]);
  // Commits open in the squash, reorder and drop dialog, oldest first.
  const [rewriting, setRewriting] = useState<Commit[] | null>(null);
  const [publishing, setPublishing] = useState(false);
  // Bumped to open the GitHub panel's new pull request form.
  const [pullRequestForm, setPullRequestForm] = useState(0);
  const [linkedOpen, setLinkedOpen] = useState(false);
  const [comparing, setComparing] = useState<ComparisonTarget | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(false);
  // A listed repository whose folder could not be found.
  const [missing, setMissing] = useState<string | null>(null);
  const pins = usePins();
  const hiddenNames = useHiddenRefs(repo.snapshot?.root ?? '');
  // A file shown with its blame in place of the history or a diff.
  const [blameFile, setBlameFile] = useState<{ file: string; oid?: string } | null>(null);
  // Opening a diff replaces any blame view.
  useEffect(() => {
    if (file) setBlameFile(null);
  }, [file]);
  /** Narrow the history to commits that changed `path`. */
  const showFileHistory = (path: string) => {
    repo.show({ historyFile: path });
    setFile(null);
    setBlameFile(null);
    setSelected(null);
  };
  const showBlame = (file: string, oid?: string) => {
    setFile(null);
    setBlameFile({ file, oid });
  };
  const { avatarFor, wantAvatars } = useAuthorAvatars(repo.path, !!auth.account);
  const updateDraft = (root: string, change: (draft: CommitDraft) => CommitDraft) =>
    setDrafts((all) => ({ ...all, [root]: change(all[root] ?? emptyDraft) }));
  // The commit the commit box is amending, and its repository.
  const [amendment, setAmending] = useState<{
    root: string;
    oid: string;
    subject: string;
  } | null>(null);
  useEffect(() => {
    if (inSandbox()) return;
    // An amended commit's message is in Git already, and amending ends with the session.
    const { [amendment?.root ?? '']: _amended, ...unfinished } = drafts;
    saveDrafts(unfinished);
  }, [drafts, amendment]);
  const [switchRequest, setSwitchRequest] = useState<Mutation | null>(null);
  const [switchMode, setSwitchMode] = useState<'stash' | 'move'>('stash');
  // Bumped when the tags waiting to be pushed change, which live outside React.
  const [tagsVersion, setTagsVersion] = useState(0);
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    Math.max(300, Number(localStorage.getItem('gitkitten.sidebar')) || 340),
  );
  // Going back to a file sets it together with its commit.
  const returning = useRef(false);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const detailRequest = useRef(0);
  const diffRequest = useRef(0);
  const diffTarget = useRef<string | null>(null);
  const snapshot = auth.account ? repo.snapshot : null;
  // Another repository fades in: a change of place rather than of selection.
  const workspace = useRef<HTMLElement>(null);
  const shownRoot = useRef(snapshot?.root);
  useLayoutEffect(() => {
    const was = shownRoot.current;
    shownRoot.current = snapshot?.root;
    if (was && snapshot && was !== snapshot.root && workspace.current)
      play(workspace.current, [{ opacity: 0.4 }, { opacity: 1 }], MOTION_BASE);
  }, [snapshot]);
  // More changed files while Branches is showing: the hidden count pops once.
  const changeCount = useChanged(
    `${snapshot?.files.length ?? 0} ${snapshot?.root}`,
    (before, now) => {
      const [was, ...root] = before.split(' ');
      const [is, ...same] = now.split(' ');
      return root.join(' ') === same.join(' ') && Number(is) > Number(was);
    },
    450,
  );
  const changesArrived = changeCount && sidebarTab !== 'changes';
  // Bisect just named the first bad commit of this repository.
  const culpritFound = useChanged(
    `${snapshot?.root}\n${snapshot?.bisect?.firstBad ?? ''}`,
    (before, now) => before.endsWith('\n') && now.startsWith(before),
    2200,
  );
  useAlerts({
    enabled: desktop,
    kinds: alertKinds(environment.settings),
    projects: environment.settings.recentRepositories,
    login: auth.account?.login ?? null,
    snapshot,
    show: toast.info,
    follow: (target) => void openOnGitHub(target.repo, target),
  });
  const working = repo.running ? mutationProgress(repo.running, snapshot?.branch ?? '') : '';
  // The sync button shows its own progress, with a way to cancel.
  const syncing = !!repo.running && TRANSFERS.includes(repo.running.action);
  // The history is covered meanwhile, as when a repository opens.
  const switching =
    repo.running && SWITCHES.includes(repo.running.action) ? shortName(repo.running.value) : null;
  const announced = syncing || switching ? null : working || null;
  useEffect(() => toast.working(announced), [toast, announced]);
  const amending = amendment?.root === snapshot?.root ? amendment : null;
  const branchPolicy = useBranchPolicy(snapshot);
  const [protectedAction, setProtectedAction] = useState<Mutation | null>(null);
  const protectedResolve = useRef<((approved: boolean) => void) | null>(null);
  const finishing = useRef(false);
  const currentRoot = useRef<string | undefined>(undefined);
  currentRoot.current = snapshot?.root;
  const currentContext = useRef('');
  currentContext.current = JSON.stringify([snapshot?.root, snapshot?.branch, auth.account?.login]);
  const finishProtected = (approved: boolean) => {
    protectedResolve.current?.(approved);
    protectedResolve.current = null;
    setProtectedAction(null);
  };
  useEffect(
    () => () => {
      protectedResolve.current?.(false);
      protectedResolve.current = null;
      setProtectedAction(null);
    },
    [snapshot?.root, snapshot?.branch, auth.account?.login],
  );
  // Tags on this branch the remote lacks, checked on opening and after syncing.
  const [missingTags, setMissingTags] = useState<{ root: string; tags: string[] } | null>(null);
  const tagsToPush = useMemo(() => {
    if (!snapshot) return [];
    const missing = missingTags?.root === snapshot.root ? missingTags.tags : [];
    const existing = new Set(
      snapshot.references
        .filter((ref) => ref.name.startsWith('refs/tags/'))
        .map((ref) => ref.name.slice('refs/tags/'.length)),
    );
    return [...new Set([...pendingTags(snapshot), ...missing])].filter((tag) => existing.has(tag));
    // tagsVersion: the app-created list lives in localStorage, outside React.
  }, [snapshot, tagsVersion, missingTags]);
  const tagsRoot = snapshot?.root;
  const checkTags = useCallback((root: string) => {
    void api
      .unpushedTags(root)
      .then((tags) => setMissingTags({ root, tags }))
      // Offline or no access: the app-created list still works.
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (tagsRoot && desktop) checkTags(tagsRoot);
  }, [tagsRoot, checkTags]);
  const commits = repo.commits;
  // Authors and dates belong to one repository's history.
  useEffect(() => setFilterChoice(NO_CHOICE), [repo.path]);
  const selectedCommit = commits.find((commit) => commit.oid === selected);
  const commitSelection = useCommitSelection(snapshot?.files, snapshot?.root);
  // Hunks of the previewed working file that can be committed one by one.
  const workingHunks = useMemo(
    () =>
      file?.source === 'working' &&
      diffOptions.context === 3 &&
      !diffOptions.ignoreWhitespace &&
      !file.file.originalPath &&
      diff &&
      !diff.binary &&
      !diff.truncated &&
      !diff.image
        ? selectableHunks(diff.text)
        : null,
    [file, diff, diffOptions],
  );
  // Kept between renders, because counting the chosen lines of a large diff takes a while.
  const { prune, hunkState, isLineIncluded, toggleHunk, setLines } = commitSelection;
  const workingPath = file?.file.path ?? '';
  const choiceDisabled = !!repo.busy || !!snapshot?.operation;
  const hunkChoice = useMemo(
    () =>
      workingHunks && {
        hunks: workingHunks,
        state: (hunk: string) => hunkState(workingPath, hunk),
        isLineIncluded: (hunk: string, line: number) => isLineIncluded(workingPath, hunk, line),
        onToggleHunk: (hunk: string) => toggleHunk(workingPath, hunk, workingHunks),
        onSetLines: (lines: LineExclusions, include: boolean) =>
          setLines(workingPath, workingHunks, lines, include),
        disabled: choiceDisabled,
      },
    [workingHunks, workingPath, choiceDisabled, hunkState, isLineIncluded, toggleHunk, setLines],
  );
  useEffect(() => {
    if (
      diffOptions.context === 3 &&
      !diffOptions.ignoreWhitespace &&
      file?.source === 'working' &&
      diff &&
      !diff.truncated
    )
      prune(file.file.path, workingHunks);
  }, [file, diff, workingHunks, prune, diffOptions]);

  useEffect(() => {
    if (!desktop) return;
    void Promise.all([api.environment(), api.openRequest().catch(() => null)])
      .then(([next, request]) => {
        if (request) setOpenRequest(request);
        next.settings = { ...next.settings, ...normalizeAppearance(next.settings) };
        settingsStore.current!.load(next.settings);
        setEnvironment(next);
        setEnvironmentLoaded(true);
      })
      .catch((error) => {
        setLaunching(false);
        reportError(errorMessage(error));
      });
  }, [reportError]);

  useEffect(() => {
    if (!auth.account && !auth.checking) {
      repo.close();
      setGithubVisible(false);
      setAmending(null);
      setPaletteOpen(false);
      setCleaning(false);
      setBlockedPull(null);
      setDialog((current) => (current?.kind === 'settings' ? current : null));
    }
  }, [auth.account, auth.checking, repo.close]);

  // Signing in or out from Settings finishes the task there, so close it.
  const signedInAs = auth.account?.login ?? null;
  const previousAccount = useRef(signedInAs);
  useEffect(() => {
    const changed = previousAccount.current !== signedInAs;
    previousAccount.current = signedInAs;
    if (changed && !auth.checking)
      setDialog((current) => (current?.kind === 'settings' ? null : current));
  }, [signedInAs, auth.checking]);

  // A stopped merge, rebase or cherry-pick is resolved from the changes panel.
  const operation = snapshot?.operation ?? null;
  useEffect(() => {
    if (!operation) return;
    setSelected(null);
    setComparing(null);
    setSidebarTab('changes');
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

  // Close a working-change preview once its file has no changes left, for
  // example after committing or discarding it.
  useEffect(() => {
    if (
      file &&
      ['working', 'staged', 'unstaged', 'untracked'].includes(file.source) &&
      snapshot &&
      !snapshot.files.some((change) => change.path === file.file.path)
    )
      setFile(null);
  }, [file, snapshot]);

  // On launch with a remembered GitHub session, reopen the last repository and its view.
  // A sign-in during this run leaves the welcome screen in place.
  useEffect(() => {
    if (!desktop || restored.current || auth.checking) return;
    if (!auth.account || repo.path) {
      restored.current = true;
      setLaunching(false);
      return;
    }
    if (!environmentLoaded) return;
    restored.current = true;
    const last = environment.settings.recentRepositories[0];
    // What the app was started with comes first, then the last repository.
    const request = openRequest;
    setOpenRequest(null);
    const plain = takePlainStart();
    void (async () => {
      const opened = request && (await followRequest(request));
      if (!opened && last && !plain) await openRepository(last);
    })().finally(() => setLaunching(false));
    // openRepository reads current state; this runs once per session.
  }, [environmentLoaded, auth.checking, auth.account, repo.path]);

  // Later requests come from a second start of the app or a clicked link.
  useEffect(() => {
    if (!desktop) return;
    const unlisten = listen('open-request', () => {
      void api
        .openRequest()
        .then((request) => request && setOpenRequest(request))
        .catch((error) => reportError(errorMessage(error)));
    });
    return () => void unlisten.then((stop) => stop());
  }, [reportError]);
  const occupied = launching || auth.checking || !!repo.busy || repo.loading || dialogBusy;
  useEffect(() => {
    // Signed out, it waits: signing in continues with it.
    if (!openRequest || occupied) return;
    if (openRequest.kind !== 'invalid' && !requireAccount()) return;
    setOpenRequest(null);
    void followRequest(openRequest);
  }, [openRequest, occupied, auth.account]);

  useEffect(() => {
    const oid = pendingCommit.current;
    if (!oid || !repo.commits.length) return;
    pendingCommit.current = null;
    if (repo.commits.some((commit) => commit.oid === oid)) setSelected(oid);
    setSidebarTab('changes');
  }, [repo.commits]);

  useEffect(() => {
    if (!repo.path || !auth.account) return;
    saveView(repo.path, {
      reference: repo.reference,
      panel: githubVisible ? 'github' : 'changes',
      commit: selected ?? pendingCommit.current,
      pullRequest,
    });
  }, [repo.path, repo.reference, githubVisible, selected, pullRequest, auth.account]);

  // A dialog only shows errors raised while it is open.
  useEffect(() => setError(''), [dialog]);

  function requireAccount() {
    if (auth.account) return true;
    toast.info('Sign in with GitHub before opening, cloning or creating a repository.');
    return false;
  }

  async function persistSettings(settings: Partial<Settings>) {
    await settingsStore.current!.update(settings);
    if (settings.gitExecutable !== undefined) {
      const next = await api.environment();
      setEnvironment((current) =>
        current.settings.gitExecutable === next.settings.gitExecutable
          ? { ...current, gitVersion: next.gitVersion, gitError: next.gitError }
          : current,
      );
    }
  }

  /** Open a pull request in the GitHub panel. */
  function showPull(number: number) {
    setSelected(null);
    pendingCommit.current = null;
    setPullRequestForm(0);
    setPullRequest(number);
    setPullLinks((count) => count + 1);
    setGithubTab({ tab: 'pulls' });
    setSidebarTab('changes');
    setGithubVisible(true);
  }
  /** Open what was asked for from outside; false when no repository was opened. */
  async function followRequest(request: OpenRequest) {
    if (request.kind === 'invalid') {
      reportError(request.message);
      return false;
    }
    if (request.kind === 'folder') return !!(await showRepository(request.path));
    const projects = [repo.path, ...environment.settings.recentRepositories].filter(Boolean);
    const path = await findClone(projects, request.owner, request.repo);
    if (!path) {
      clone(request.url);
      return false;
    }
    const opened = await showRepository(path);
    if (!opened) return false;
    setDialog(null);
    if (request.pull) showPull(request.pull);
    else if (request.branch) {
      const change = branchSwitch(opened, request.branch);
      if (change)
        confirm(
          `Switch to ${request.branch}?`,
          `The link you opened is for the branch ${request.branch}. You are on ${opened.branch}.`,
          change,
        );
      else if (change === undefined)
        toast.info(`Fetch to get the branch ${request.branch}, then switch to it.`);
    }
    return true;
  }

  // The repository open before this one, which Ctrl+Tab goes back to.
  const previousRepository = snapshot
    ? environment.settings.recentRepositories.find((path) => path !== snapshot.root)
    : environment.settings.recentRepositories[0];
  function switchRepository() {
    if (previousRepository) void openRepository(previousRepository);
  }
  /** Make the interface a size larger (1) or smaller (-1), or back to 100% (0). */
  function zoomBy(by: 1 | -1 | 0) {
    const zoom = by ? stepZoom(environment.settings.zoom, by) : 100;
    if (zoom === (environment.settings.zoom ?? 100)) return;
    void persistSettings({ zoom }).catch((error) => reportError(errorMessage(error)));
    toast.info(`Interface size ${zoom}%`);
  }
  const openInboxItem = (item: InboxItem) =>
    void openOnGitHub(
      item.repo,
      item.alert
        ? { security: item.alert.url }
        : item.pull
          ? { pull: item.number }
          : { issue: item.number },
    );
  /**
   * Show a pull request, issue or workflow run of `owner/name` in its repository when
   * it is one of the recent ones, otherwise on GitHub.
   */
  async function openOnGitHub(
    name: string,
    place: { pull?: number; issue?: number; run?: number; security?: string },
  ) {
    const [owner, repoName] = name.split('/');
    const projects = [repo.path, ...environment.settings.recentRepositories].filter(Boolean);
    const path = await findClone(projects, owner, repoName);
    if (!path) {
      const host = environment.settings.githubHost || 'github.com';
      if (place.security) return attempt(api.openUrl(place.security));
      const page = place.pull
        ? `pull/${place.pull}`
        : place.issue
          ? `issues/${place.issue}`
          : `actions/runs/${place.run}`;
      attempt(api.openUrl(`https://${host}/${name}/${page}`));
      return;
    }
    if (path !== repo.path && !(await showRepository(path))) return;
    if (place.pull) return showPull(place.pull);
    setSelected(null);
    setPullRequestForm(0);
    setGithubTab(
      place.security
        ? { tab: 'security' }
        : place.issue
          ? { tab: 'issues', issue: place.issue }
          : { tab: 'actions', run: place.run },
    );
    setSidebarTab('changes');
    setGithubVisible(true);
  }
  const openRepository = async (path: string) => void (await showRepository(path));
  /** `replaces` is the folder the repository was in before, when it has moved. */
  async function showRepository(path: string, replaces?: string) {
    if (!requireAccount()) return;
    try {
      setSelected(null);
      setFile(null);
      setError('');
      setGithubVisible(false);
      setSelectedStash(null);
      setPicked([]);
      setCherryPicking(null);
      setPullRequest(null);
      setComparing(null);
      pendingCommit.current = null;
      const view = loadView(path);
      const opened = await repo.open(path, view?.reference);
      const root = opened?.root;
      const restore = root && (root === path ? view : loadView(root));
      if (restore) {
        setGithubVisible(restore.panel === 'github');
        setGithubTab({ tab: 'pulls' });
        setPullRequest(restore.pullRequest);
        pendingCommit.current = restore.commit;
      }
      if (root)
        await persistSettings({
          recentRepositories: [
            root,
            ...environment.settings.recentRepositories.filter(
              (item) => item !== root && item !== replaces,
            ),
          ].slice(0, 20),
        });
      return opened;
    } catch (error) {
      const listed =
        environment.settings.recentRepositories.includes(path) ||
        pins.repositories.includes(path) ||
        workspaceLayout.workspaces.some((item) => item.paths.includes(path));
      if (listed && repositoryMissing(error)) setMissing(path);
      else reportError(errorMessage(error));
    }
  }
  /** Find a listed repository's new folder, keeping its place, pins and draft. */
  async function locateRepository(from: string) {
    const path = await chooseFolder(`Where is ${repositoryName(from)} now?`);
    if (typeof path !== 'string') return;
    const root = (await showRepository(path, from))?.root;
    if (!root) return;
    setMissing(null);
    if (root === from) return;
    movePins(from, root);
    setWorkspaceLayout((layout) => ({
      workspaces: layout.workspaces.map((item) => ({
        ...item,
        paths: [...new Set(item.paths.map((other) => (other === from ? root : other)))],
      })),
    }));
    setDrafts(({ [from]: draft, ...others }) => (draft ? { [root]: draft, ...others } : others));
  }

  // A held shortcut must not open a second folder window.
  const choosing = useRef(false);
  async function chooseFolder(title: string) {
    if (choosing.current) return null;
    choosing.current = true;
    try {
      return await open({ directory: true, multiple: false, title });
    } finally {
      choosing.current = false;
    }
  }
  async function chooseRepository() {
    if (!requireAccount()) return;
    if (!desktop) {
      reportError('Native repository access is available in the desktop app. Run npm run desktop.');
      return;
    }
    const path = await chooseFolder('Open a Git repository');
    if (typeof path === 'string') await openRepository(path);
  }

  async function initializeRepository() {
    if (!requireAccount()) return;
    if (!desktop) return reportError('Run npm run desktop to access your filesystem.');
    setDialog({ kind: 'new' });
  }
  async function createRepository(destination: string, files: StarterFiles) {
    setDialogBusy(true);
    try {
      await api.create(destination, undefined, files);
      await openRepository(destination);
      setDialog(null);
    } catch (error) {
      reportError(errorMessage(error));
    } finally {
      setDialogBusy(false);
    }
  }

  /** Uncover the history, where a diff or blame may be in front of it. */
  const showHistoryPanel = () => {
    setFile(null);
    setBlameFile(null);
  };
  /** Show the branch that was just checked out. */
  const showSwitched = () => {
    showHistoryPanel();
    return repo.showCurrent();
  };
  const mutate = async (request: Mutation) => {
    if (!requireAccount()) return false;
    if (branchPolicy && warnForProtected(branchPolicy.policy, branchPolicy.remote, request)) {
      if (protectedResolve.current) return false;
      const context = currentContext.current;
      const approved = await new Promise<boolean>((resolve) => {
        protectedResolve.current = resolve;
        setProtectedAction(request);
      });
      if (!approved || currentContext.current !== context) return false;
    }
    if (snapshot?.files.length && SWITCHES.includes(request.action) && !request.changes) {
      if (request.action === 'checkout' && request.value === snapshot.branch) {
        await showSwitched();
        return true;
      }
      setSwitchMode('stash');
      setSwitchRequest(request);
      return false;
    }
    const root = snapshot?.root;
    // Tags made in the app go out with the next push, like GitHub Desktop.
    const tags = request.action === 'push' ? tagsToPush : [];
    if (tags.length) request = { ...request, tags };
    const done = await repo.mutate(request);
    if (done && ['checkout', 'checkout_remote', 'branch_create'].includes(request.action))
      showHistoryPanel();
    if (done && request.action === 'cherry_pick_many') setPicked([]);
    if (done && root && request.value) {
      if (request.action === 'tag_create') addPendingTag(root, request.value);
      if (['tag_delete', 'tag_push'].includes(request.action))
        removePendingTags(root, [request.value]);
    }
    if (done && root && tags.length) removePendingTags(root, tags);
    if (done) setTagsVersion((version) => version + 1);
    if (
      done &&
      root &&
      ['fetch', 'pull', 'push', 'tag_push', 'tag_remote_delete'].includes(request.action)
    )
      checkTags(root);
    const message = done && mutationSuccess(request);
    if (message) toast.success(message);
    return done;
  };

  /** Open the GitHub panel on the new pull request form for the current branch. */
  function startPullRequest() {
    setSelected(null);
    setFile(null);
    setComparing(null);
    setSidebarTab('changes');
    setGithubVisible(true);
    setGithubTab({ tab: 'pulls' });
    setPullRequestForm((count) => count + 1);
  }
  /** Bring a pull request merged on GitHub home, and delete branches it leaves behind. */
  const finishPull = (remote: GitHubRemote): FinishPull => ({
    current: snapshot?.branch,
    branches: (pr) => (snapshot ? mergedBranches(pr, snapshot, remote) : []),
    blocker: (pr) =>
      snapshot?.operation
        ? `Finish or abort the ${snapshot.operation} first.`
        : repo.busy && !finishing.current
          ? 'Wait for the current action to finish.'
          : !!snapshot?.files.length &&
            snapshot.branch !== pr.base?.ref &&
            `Commit or stash your changes to switch to ${pr.base?.ref}.`,
    run: async (pr, remove) => {
      const root = snapshot?.root;
      const base = pr.base?.ref;
      if (!root || !base || finishing.current) return false;
      finishing.current = true;
      // Every step goes to the repository it started in, or not at all.
      const step = async (request: Mutation) =>
        currentRoot.current === root && (await repo.mutate(request));
      try {
        // Also notices when GitHub has already deleted the branch.
        if (!(await step({ action: 'fetch', value: remote.remote }))) return false;
        const change = branchSwitch(await api.repository(root), base);
        if (change === undefined) throw new Error(`This repository has no branch ${base}.`);
        if (change && !(await step(change))) return false;
        if (!(await step({ action: 'pull' }))) return false;
        const gone: string[] = [];
        const left = remove.length
          ? mergedBranches(pr, await api.repository(root), remote).filter((ref) =>
              remove.includes(ref),
            )
          : [];
        for (const ref of left) {
          const local = ref.startsWith('refs/heads/');
          const deleted = await step({
            action: local ? 'branch_delete' : 'remote_branch_delete',
            value: local ? shortRef(ref) : ref,
            force: local,
            base: pr.head.sha,
          });
          if (deleted) gone.push(ref);
        }
        toast.success(
          `You are on ${base} with the merged work.${gone.length ? ` Deleted ${branchPlaces(gone)}.` : ''}`,
        );
        return true;
      } catch (error) {
        reportError(errorMessage(error));
        return false;
      } finally {
        finishing.current = false;
      }
    },
  });
  /** Delete a local branch, then its copy on the remote, each only where the user saw it. */
  async function deleteBranch(root: string, branch: Reference, copy?: RemoteCopy) {
    setDeleting(null);
    // The local branch goes first: Git may refuse it, and only that step can be undone.
    const done = await mutate({
      action: 'branch_delete',
      value: shortRef(branch.name),
      force: true,
      base: branch.oid,
    });
    if (done && copy && currentRoot.current === root)
      await mutate({ action: 'remote_branch_delete', value: copy.ref.name, base: copy.ref.oid });
  }
  /** Replace the diverged upstream, leased on the commit the user last fetched. */
  function forcePush() {
    if (!snapshot?.upstream) return;
    const expected = snapshot.references.find(
      (ref) => ref.name === `refs/remotes/${snapshot.upstream}`,
    )?.oid;
    if (!expected) return;
    confirm(
      'Force push?',
      `Replace ${snapshot.upstream} with your ${snapshot.branch}? Its ${snapshot.behind} ${snapshot.behind === 1 ? 'commit' : 'commits'} not on your branch will be removed from the remote. GitKitten only pushes if ${snapshot.upstream} is still at ${expected.slice(0, 7)}, so work someone pushed since your last fetch is never overwritten.`,
      { action: 'push_force_lease', base: expected },
    );
  }
  /**
   * The dragged commits, oldest first, or why they cannot be cherry-picked. One found by
   * searching all history may not be loaded; the backend checks it then.
   */
  function droppedCommits(drop: CommitDrag): Commit[] | null {
    const list = draggedOids(drop).map(
      (oid) =>
        commits.find((item) => item.oid === oid) ??
        ({ oid, subject: drop.label, parents: [oid] } as unknown as Commit),
    );
    if (list.some((commit) => commit.parents.length !== 1)) {
      setError('Merge and root commits cannot be cherry-picked.');
      return null;
    }
    return list;
  }
  /** Commits dropped on a local branch: choose to cherry-pick them there, with it chosen. */
  function dropCommitOnBranch(ref: Reference, drop: CommitDrag) {
    if (!snapshot || repo.busy || snapshot.operation) return;
    const list = droppedCommits(drop);
    if (list) setCherryPicking({ commits: list, branch: ref.name });
  }
  /** Dropping commits cherry-picks them; dropping a branch merges it. */
  function dropOnBranch(drop: DragPayload) {
    if (!snapshot) return;
    if (drop.kind === 'ref')
      return confirm('Merge branch?', `Merge ${shortRef(drop.name)} into ${snapshot.branch}?`, {
        action: 'merge',
        value: drop.name,
      });
    const list = droppedCommits(drop);
    if (!list) return;
    if (list.length === 1)
      return confirm(
        'Cherry-pick commit?',
        `Apply ${drop.oid.slice(0, 7)} “${drop.label}” as a new commit on ${snapshot.branch}? If it conflicts, resolve the files and continue, or abort.`,
        { action: 'cherry_pick', value: drop.oid },
      );
    // As the picked commits' menu asks, with the same check.
    const tip = snapshot.references.find((ref) => ref.current)?.oid;
    if (list.some((commit) => commit.oid === tip))
      return setError('The tip of the current branch is already on it.');
    const count = `${list.length} commits`;
    confirm(
      `Cherry-pick ${count}?`,
      `Apply ${count} to ${snapshot.branch} as new commits, oldest first: ${list
        .map((commit) => commit.oid.slice(0, 7))
        .join(', ')}. If one conflicts, resolve it and continue, or abort to undo them all.`,
      { action: 'cherry_pick_many', oids: list.map((commit) => commit.oid) },
    );
  }

  function input(action: string, title: string, placeholder: string, base?: string) {
    // Tags have their own dialog, with an optional message for annotated tags.
    if (action === 'tag_create') return setTagging({ title, base });
    setDialogValue('');
    setDialog({ kind: 'input', action, title, placeholder, base });
  }
  function confirm(title: string, message: string, request: Mutation) {
    setDialog({ kind: 'confirm', title, message, request });
  }
  /** Undo the last operation the backend recorded, after confirming. */
  function undoLastOperation() {
    const undo = snapshot?.undo;
    if (!undo || repo.busy || snapshot.operation) return;
    confirm(`Undo ${undo.label}?`, undo.detail, { action: 'undo', value: undo.id });
  }

  // The branch tip, offered for undo under the changes while it is unpushed.
  // History may be filtered to another branch or a file, so load the tip on
  // its own when the list does not include it.
  const headOid = snapshot?.references.find((ref) => ref.current)?.oid ?? null;
  const listedHead = headOid ? commits.find((commit) => commit.oid === headOid) : undefined;
  const [loadedHead, setLoadedHead] = useState<Commit | null>(null);
  useEffect(() => {
    if (!repo.path || !headOid || listedHead) return;
    let current = true;
    api
      .history(repo.path, 1, headOid)
      .then((found) => current && setLoadedHead(found[0]?.oid === headOid ? found[0] : null))
      .catch(() => current && setLoadedHead(null));
    return () => {
      current = false;
    };
  }, [repo.path, headOid, listedHead]);
  const headCommit = listedHead ?? (loadedHead?.oid === headOid ? loadedHead : undefined);
  const undoable = snapshot && headCommit && !undoBlocker(headCommit, snapshot) ? headCommit : null;
  const menuActions: MenuActions = {
    mutate: (request) => void mutate(request),
    rename: (branch) => {
      setDialogValue(branch);
      setDialog({
        kind: 'input',
        action: 'branch_rename',
        title: `Rename ${branch}`,
        placeholder: 'New branch name',
        rename: branch,
      });
    },
    deleteBranch: (branch) => snapshot && setDeleting({ branch, snapshot }),
    amendCommit: (commit) => {
      const root = snapshot!.root;
      void api
        .details(repo.path, commit.oid)
        .then((details) => details.message)
        .catch(() => commit.subject)
        .then((message) => {
          setSelected(null);
          setSidebarTab('changes');
          updateDraft(root, (draft) => loadMessage(draft, message));
          setAmending({ root, oid: commit.oid, subject: commit.subject });
        });
    },
    rewordCommit: setRewording,
    cherryPick: (commits) => setCherryPicking({ commits }),
    rewriteCommits: (commit) => {
      if (snapshot) setRewriting(rewriteRange(commit, snapshot, commits));
    },
    createPullRequest: () => startPullRequest(),
    compare: (base, head, direct) => {
      setSelected(null);
      setFile(null);
      setGithubVisible(false);
      setSidebarTab('changes');
      setComparing({ base, head, direct });
    },
    undoCommit: (commit) =>
      void (async () => {
        const root = snapshot!.root;
        const message = await api
          .details(repo.path, commit.oid)
          .then((details) => details.message)
          .catch(() => commit.subject);
        if (!(await mutate({ action: 'commit_undo', value: commit.oid }))) return;
        setSelected(null);
        setSidebarTab('changes');
        updateDraft(root, (draft) => restoreMessage(draft, message));
      })(),
    copyPatch: (commit) =>
      void api
        .commitPatch(repo.path, commit.oid)
        .then((patch) => navigator.clipboard.writeText(patch))
        .then(() => showCopied('Copied the patch.') || toast.success('Copied the patch.'))
        .catch((error) => reportError(errorMessage(error))),
    addChanges: snapshot
      ? {
          files: chosenChanges(snapshot.files, commitSelection).paths.length,
          start: addChangesTo,
        }
      : undefined,
    hidden: snapshot
      ? {
          names: hiddenNames,
          toggle: (name) => toggleHidden(snapshot.root, name),
          hideRemote: (remote) => hideRemote(snapshot.root, remote),
        }
      : undefined,
    pins: snapshot
      ? {
          names: pins.branches[snapshot.root] ?? [],
          toggle: (name) => toggleBranchPin(snapshot.root, name),
          move: (name, target) => moveBranchPin(snapshot.root, name, target),
        }
      : undefined,
    confirm,
    input,
    showHistory: (reference) => {
      repo.show({ reference });
      setFile(null);
    },
    copy: (text, what) =>
      void navigator.clipboard
        .writeText(text)
        .then(() => showCopied(`Copied the ${what}.`) || toast.success(`Copied the ${what}.`))
        .catch(() => reportError('Could not copy to the clipboard.')),
    viewOnGitHub: (oid) =>
      void api
        .githubRemote(repo.path)
        .then((remote) =>
          remote
            ? api.openUrl(
                `${remote.webUrl ?? `https://github.com/${remote.owner}/${remote.repo}`}/commit/${oid}`,
              )
            : reportError('This repository has no GitHub.com remote.'),
        )
        .catch((error) => reportError(errorMessage(error))),
  };
  /** Put the ticked changes into an earlier, unpushed commit. */
  function addChangesTo(commit: Commit) {
    if (!snapshot) return;
    const chosen = chosenChanges(snapshot.files, commitSelection);
    const count = chosen.paths.length;
    const large = (snapshot.largeFiles ?? []).filter((item) => chosen.paths.includes(item.path));
    confirm(
      'Add changes to this commit?',
      `Add the selected changes in ${count === 1 ? displayPath(chosen.paths[0]) : `${count} files`} to ${commit.oid.slice(0, 7)} “${commit.subject}”? That commit and any after it are replaced with new ones; your other changes stay as they are. Commit hooks do not run.${
        large.length
          ? ` ${large.map((item) => displayPath(item.path)).join(', ')} ${large.length === 1 ? 'is' : 'are'} large: GitHub refuses files over 100 MB and warns above 50 MB.`
          : ''
      }`,
      { action: 'commit_fixup', value: commit.oid, ...chosen },
    );
  }
  function openRefMenu(ref: Reference, event: React.MouseEvent<HTMLElement>) {
    if (!snapshot) return;
    menus.open(
      event,
      `Actions for ${shortRef(ref.name)}`,
      refMenu(ref, snapshot, !!repo.busy, menuActions),
    );
  }
  function openRepositoryMenu(path: string, event: React.MouseEvent<HTMLElement>) {
    menus.open(
      event,
      `Actions for ${repositoryName(path)}`,
      repositoryMenu({
        pins: pins.repositories,
        path,
        editorName: chosenEditor,
        openDisabled: inSandbox() && 'Available in the desktop app.',
        removeDisabled: (!!repo.busy || repo.loading) && 'Wait for the current action to finish.',
        togglePin: () => toggleRepositoryPin(path),
        movePin: (target) => moveRepositoryPin(path, target),
        copyPath: () => menuActions.copy(displayPath(path), 'path'),
        open: (action) => attempt(api.openFolder(path, action)),
        remove: () => void removeRepository(path),
      }),
    );
  }
  /** Take a repository off every list. Its folder and any commit draft are kept. */
  async function removeRepository(path: string) {
    try {
      await persistSettings({
        recentRepositories: environment.settings.recentRepositories.filter((item) => item !== path),
      });
    } catch (error) {
      return reportError(errorMessage(error));
    }
    if (pins.repositories.includes(path)) toggleRepositoryPin(path);
    setWorkspaceLayout((layout) => ({
      workspaces: layout.workspaces.map((item) => ({
        ...item,
        paths: item.paths.filter((other) => other !== path),
      })),
    }));
    if (path === snapshot?.root) {
      setSelected(null);
      setFile(null);
      setBlameFile(null);
      setGithubVisible(false);
      setAmending(null);
      repo.close();
    }
    toast.success(`Removed ${repositoryName(path)} from GitKitten. No files were deleted.`);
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
    if (!returning.current) setFile(null);
    returning.current = false;
    if (!selected) return;
    void api
      .details(repo.path, selected)
      .then((details) => {
        if (request === detailRequest.current) setDetails(details);
      })
      .catch((error) => {
        if (request === detailRequest.current) reportError(errorMessage(error));
      });
  }, [selected, repo.path, reportError]);

  // Only working-tree diffs follow repository refreshes; commit, compare and stash
  // diffs are fixed by their commit IDs.
  const workingDiff =
    !!file && ['staged', 'unstaged', 'untracked', 'working'].includes(file.source);
  const diffRevision = workingDiff ? repo.revision : 0;
  useEffect(() => {
    const request = ++diffRequest.current;
    const target = file
      ? JSON.stringify([repo.path, file.file.path, file.source, file.oid, diffOptions])
      : null;
    // A refresh of the same file reloads in place instead of blanking the view.
    if (target !== diffTarget.current) setDiff(null);
    diffTarget.current = target;
    if (!file || file.source === 'conflict') return;
    void api
      .diff(
        repo.path,
        file.file.path,
        file.source,
        file.oid,
        diffOptions.context,
        diffOptions.ignoreWhitespace,
      )
      .then((next) => {
        if (request === diffRequest.current)
          setDiff((previous) => (sameDiff(previous, next) ? previous : next));
      })
      .catch((error) => {
        if (request === diffRequest.current) {
          reportError(errorMessage(error));
          setDiff({ text: errorMessage(error), binary: true, truncated: false });
        }
      });
  }, [file, repo.path, diffRevision, reportError, diffOptions]);

  const loadedCommits = useMemo(() => new Set(commits.map((commit) => commit.oid)), [commits]);
  const inView = (place: Place) =>
    place.reference === repo.reference && place.historyFile === repo.historyFile;
  const isWorking = ({ file }: Place) =>
    !!file && file.source !== 'commit' && file.source !== 'compare';
  /** A place's working file as it is now, if it can still be shown the same way. */
  const workingFile = ({ file }: Place) =>
    snapshot?.files.find(
      (change) =>
        change.path === file?.file.path && isConflicted(change) === (file.source === 'conflict'),
    );
  const visits = useVisits(
    repo.path,
    {
      reference: repo.reference,
      historyFile: repo.historyFile,
      loaded: repo.loaded,
      commit: selected,
      comparing,
      file,
      blame: blameFile,
    },
    // A rewritten commit has left its history, and a committed file has no changes to show.
    (place) =>
      (!place.commit || !inView(place) || loadedCommits.has(place.commit)) &&
      (!isWorking(place) || !!workingFile(place)),
    (place) => {
      const moved = !inView(place);
      if (moved)
        repo.show({ reference: place.reference, historyFile: place.historyFile }, place.loaded);
      pendingCommit.current = null;
      returning.current = place.commit !== selected;
      setSelected(place.commit);
      setComparing(place.comparing);
      const working = isWorking(place) && workingFile(place);
      setFile(place.file && working ? { ...place.file, file: working } : place.file);
      setBlameFile(place.blame);
      setReveal(place.commit ? { oid: place.commit, stale: moved ? commits : undefined } : null);
      setSidebarTab('changes');
      setGithubVisible(false);
    },
  );
  // The history is covered while a repository opens or a branch is switched to.
  const covered = !snapshot || !!repo.openingPath || !!switching;
  const back = !covered && visits.back;
  const forward = !covered && visits.forward;

  function showChanges() {
    setSidebarTab('changes');
    setSelected(null);
    setComparing(null);
    setGithubVisible(false);
  }
  function showGraph() {
    setFile(null);
    setBlameFile(null);
  }
  function findInHistory() {
    showGraph();
    requestAnimationFrame(() => document.getElementById('history-search')?.focus());
  }
  function showGitHub(tab: GitHubTab) {
    // An earlier request for the new pull request form is over.
    setPullRequestForm(0);
    setGithubTab({ tab });
    setGithubVisible(true);
    setSidebarTab('changes');
  }
  /** Open the file after or before the shown one in the list beside it. */
  function stepFile(by: 1 | -1) {
    const files = [
      ...document.querySelectorAll<HTMLElement>('#changes-panel [data-file]:not(:disabled)'),
    ];
    if (!files.length) return;
    const shown = files.findIndex((item) => item.dataset.file === file?.file.path);
    const next = files[shown < 0 ? (by > 0 ? 0 : files.length - 1) : shown + by];
    next?.click();
    next?.scrollIntoView({ block: 'nearest' });
  }
  const attempt = (task: Promise<unknown>) =>
    void task.catch((error) => reportError(errorMessage(error)));
  const editorFor = (file: string) => ({
    name: chosenEditor,
    disabled: inSandbox() && 'Available in the desktop app.',
    open: (line: number) => attempt(api.fileAction(repo.path, file, 'editor', line)),
  });
  const openTerminal = () => attempt(api.openTerminal(repo.path));
  const opening = repo.openingPath && repositoryName(repo.openingPath);
  const idle = !!snapshot && !repo.loading && !repo.busy;
  const currentBranch = snapshot?.references.find(
    (ref) => ref.current && ref.name.startsWith('refs/heads/'),
  );
  const cleanUpBranches = idle && !snapshot.operation && (() => setCleaning(true));
  const recoverCommits = !!snapshot && (() => setRecovering(true));
  /** What the command palette offers, from the state when it is open. */
  function paletteItems(): PaletteItem[] {
    const actions = availableActions().flatMap((action): PaletteItem[] => {
      const item = paletteActions[action];
      // Resolved again when chosen, in case something started meanwhile.
      return item ? [{ ...item, id: action, kind: 'action', run: () => runAction(action) }] : [];
    });
    const branches =
      idle && !snapshot.operation
        ? pinnedFirst(
            switchableBranches(snapshot).filter((ref) => !ref.current),
            pins.branches[snapshot.root] ?? [],
            (ref) => ref.name,
          )
        : [];
    const repositories =
      auth.account && !repo.busy && !repo.loading
        ? [...new Set([...pins.repositories, ...environment.settings.recentRepositories])].filter(
            (path) => path !== snapshot?.root,
          )
        : [];
    return [
      ...actions,
      ...branches.map(
        (ref): PaletteItem => ({
          id: ref.name,
          kind: 'branch',
          label: shortRef(ref.name),
          words: 'switch branch checkout',
          run: () => mutate(switchTo(ref)),
        }),
      ),
      ...repositories.map(
        (path): PaletteItem => ({
          id: `repository ${path}`,
          kind: 'repository',
          label: repositoryName(path),
          detail: displayPath(path),
          words: 'open repository project',
          run: () => openRepository(path),
        }),
      ),
    ];
  }
  useMenuActions({
    palette: () => setPaletteOpen(true),
    previous_repository: !!previousRepository && !repo.loading && switchRepository,
    zoom_in: () => zoomBy(1),
    zoom_out: () => zoomBy(-1),
    zoom_reset: () => zoomBy(0),
    cleanup_branches: cleanUpBranches,
    recover_commits: recoverCommits,
    insights: !!snapshot && (() => setInsightsOpen(true)),
    settings: () => setDialog({ kind: 'settings' }),
    new_repository: initializeRepository,
    open: chooseRepository,
    clone: () => clone(),
    activity: !!auth.account && (() => setActivityOpen(true)),
    help: () => setShortcutsOpen(true),
    website: () => attempt(api.openUrl(PROJECT_URL)),
    report_issue: () => attempt(api.openUrl(`${PROJECT_URL}/issues/new`)),
    ...(snapshot && {
      back,
      forward,
      changes: showChanges,
      history: showGraph,
      find: findInHistory,
      branches: () => setSidebarTab('branches'),
      pulls: () => showGitHub('pulls'),
      issues: () => showGitHub('issues'),
      actions: () => showGitHub('actions'),
      releases: () => showGitHub('releases'),
      security: () => showGitHub('security'),
      refresh: idle && (() => void repo.refresh()),
      undo: idle && !!snapshot.undo && !snapshot.operation && undoLastOperation,
      rename_branch:
        idle &&
        !snapshot.operation &&
        !!currentBranch &&
        (() => menuActions.rename(shortRef(currentBranch.name))),
      view_github:
        snapshot.remotes.length > 0 &&
        (() =>
          attempt(
            api.githubRemote(repo.path).then((remote) => {
              if (!remote) throw new Error('This repository has no GitHub remote.');
              return api.openUrl(
                remote.webUrl ?? `https://github.com/${remote.owner}/${remote.repo}`,
              );
            }),
          )),
      terminal: !repo.busy && openTerminal,
      reveal: () => attempt(api.openFolder(repo.path, 'reveal')),
      editor: () => attempt(api.openFolder(repo.path, 'editor')),
    }),
  });

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      // Ctrl+Tab and zoom work behind dialogs too, as a browser's would.
      if (matchesShortcut(event, 'previousRepository')) {
        event.preventDefault();
        if (!shortcutsBlocked() && previousRepository && !repo.loading) switchRepository();
        return;
      }
      for (const [action, by] of [
        ['zoomIn', 1],
        ['zoomOut', -1],
        ['zoomReset', 0],
      ] as const)
        if (matchesShortcut(event, action)) {
          event.preventDefault();
          zoomBy(by);
          return;
        }
      if (
        matchesShortcut(event, 'commit') &&
        (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement)
      ) {
        event.preventDefault();
        event.target.form?.requestSubmit();
        return;
      }
      if (shortcutsBlocked()) return;
      if (matchesShortcut(event, 'help')) {
        event.preventDefault();
        setShortcutsOpen(true);
      }
      if (matchesShortcut(event, 'open')) {
        event.preventDefault();
        void chooseRepository();
      }
      if (snapshot && !repo.loading && !repo.busy && matchesShortcut(event, 'refresh')) {
        event.preventDefault();
        void repo.refresh();
      }
      // Ctrl+Z in a text field stays the field's own undo.
      const typing = isTyping(event);
      if (snapshot?.undo && !typing && matchesShortcut(event, 'undo')) {
        event.preventDefault();
        undoLastOperation();
      }
      if (snapshot && matchesShortcut(event, 'find')) {
        event.preventDefault();
        findInHistory();
      }
      if (matchesShortcut(event, 'palette')) {
        event.preventDefault();
        setPaletteOpen(true);
      }
      const panels: Partial<Record<keyof typeof shortcuts, () => void>> = {
        changes: showChanges,
        history: showGraph,
        branches: () => setSidebarTab('branches'),
        pulls: () => showGitHub('pulls'),
        issues: () => showGitHub('issues'),
        actions: () => showGitHub('actions'),
        releases: () => showGitHub('releases'),
        ...(!typing && {
          nextFile: () => stepFile(1),
          previousFile: () => stepFile(-1),
          back: () => back && back(),
          forward: () => forward && forward(),
        }),
      };
      for (const [action, show] of Object.entries(panels))
        if (snapshot && matchesShortcut(event, action as keyof typeof shortcuts)) {
          event.preventDefault();
          show();
          break;
        }
    };
    // A mouse's own back and forward buttons.
    const mouseup = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      const go = event.button === 3 ? back : forward;
      if (go && !shortcutsBlocked()) go();
    };
    window.addEventListener('keydown', keydown);
    window.addEventListener('mouseup', mouseup);
    return () => {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('mouseup', mouseup);
    };
  });

  function resize(event: React.PointerEvent) {
    const start = event.clientX;
    const width = sidebarWidth;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    // Lit for as long as it is held, wherever the pointer goes.
    handle.classList.add('dragging');
    const move = (e: PointerEvent) => {
      const next = Math.max(300, Math.min(560, width + e.clientX - start));
      setSidebarWidth(next);
      localStorage.setItem('gitkitten.sidebar', String(next));
    };
    const end = () => {
      handle.classList.remove('dragging');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
  }

  /** Clone `url` into `destination` (a folder that must not exist yet) and open it. */
  async function cloneInto(destination: string, url: string) {
    if (!requireAccount()) return;
    setDialogBusy(true);
    try {
      if (!desktop) throw new Error('Run npm run desktop to clone repositories.');
      const { submoduleError } = await api.create(destination, url);
      await openRepository(destination);
      setDialog(null);
      if (submoduleError)
        toast.info(
          `Cloned, but some submodules could not be downloaded: ${submoduleError.split('\n').pop()}`,
        );
    } catch (error) {
      if (isCancelled(error)) reportCancelled('clone');
      else reportError(errorMessage(error));
    } finally {
      setDialogBusy(false);
    }
  }

  async function submitDialog(event: React.FormEvent) {
    event.preventDefault();
    if (!dialog) return;
    if (!requireAccount()) return;
    if (dialog.kind === 'confirm') {
      // Nothing to correct here if it fails, so make way for the progress and result.
      setDialog(null);
      await mutate(dialog.request);
      return;
    }
    setDialogBusy(true);
    try {
      if (dialog.kind === 'input') {
        const success = await mutate(
          dialog.rename
            ? { action: dialog.action, value: dialog.rename, target: dialogValue.trim() }
            : {
                action: dialog.action,
                value: dialogValue,
                ...(dialog.base ? { base: dialog.base } : {}),
                ...(dialog.paths ? { paths: dialog.paths } : {}),
              },
        );
        if (success) setDialog(null);
      }
    } catch (error) {
      reportError(errorMessage(error));
    } finally {
      setDialogBusy(false);
    }
  }

  const statusBar = (
    <StatusBar
      snapshot={snapshot}
      busy={working || (dialogBusy ? 'Working…' : '')}
      sandbox={inSandbox()}
    />
  );
  const brand = (
    <div className="brand">
      <img src="/brand/gitkitten-logo.png" alt="GitKitten" />
      <span>
        Git<span>Kitten</span>
      </span>
    </div>
  );
  const headerActions = (
    <div className="header-right">
      {!auth.account && (
        <button
          aria-label="Keyboard shortcuts"
          data-tooltip="Keyboard shortcuts"
          onClick={() => setShortcutsOpen(true)}
        >
          <Keyboard size={18} />
        </button>
      )}
      {auth.account && (
        <InboxButton
          login={auth.account.login}
          projects={[repo.path, ...environment.settings.recentRepositories].filter(Boolean)}
          onOpen={openInboxItem}
        />
      )}
      {auth.account ? (
        <AccountMenu
          account={auth.account}
          onShortcuts={() => setShortcutsOpen(true)}
          onActivity={() => setActivityOpen(true)}
          onTerminal={snapshot ? openTerminal : undefined}
          terminalDisabled={!!repo.busy}
          onSettings={() => setDialog({ kind: 'settings' })}
          onSignOut={async () => setConfirmSignOut(true)}
        />
      ) : (
        <button
          data-tooltip="Settings"
          aria-label="Settings"
          disabled={!desktop}
          onClick={() => setDialog({ kind: 'settings' })}
        >
          <SettingsIcon size={18} />
        </button>
      )}
    </div>
  );

  // Name the repository only once a signed-in session is known to reopen it.
  const restoring = environmentLoaded && auth.account && environment.settings.recentRepositories[0];

  return (
    <CodeDisplayContext value={code}>
      <Suggestions path={repo.path} account={auth.account?.login ?? null}>
        <div
          inert={launching || sandboxHold}
          className="app-shell"
          style={
            {
              '--sidebar-width': `${sidebarWidth}px`,
            } as React.CSSProperties
          }
        >
          {/* With a repository open, the toolbar carries the brand and account. */}
          {!snapshot && (
            <header className="app-header">
              {brand}
              {headerActions}
            </header>
          )}
          <UpdateBanner />
          {!launching && <UpdatePopup busy={!!working || dialogBusy} />}
          {activityOpen && <ActivityDialog onClose={() => setActivityOpen(false)} />}
          {auth.account && workspacesOpen && (
            <WorkspaceDialog
              path={snapshot?.root || ''}
              busy={!!repo.busy || repo.loading}
              recent={environment.settings.recentRepositories}
              layout={workspaceLayout}
              setLayout={setWorkspaceLayout}
              onOpen={openRepository}
              onError={reportError}
              onRefresh={repo.refresh}
              onClose={() => setWorkspacesOpen(false)}
            />
          )}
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
                tagsToPush={tagsToPush.length}
                recentRepositories={environment.settings.recentRepositories}
                remoteStatus={remoteStatus}
                busy={!!repo.busy}
                openingPath={repo.openingPath}
                syncing={repo.busy}
                synced={repo.synced}
                path={repo.path}
                onOpen={chooseRepository}
                onClone={() => clone()}
                onNew={initializeRepository}
                workspaces={workspaceLayout.workspaces}
                onWorkspaces={() => setWorkspacesOpen(true)}
                onRecent={openRepository}
                onRepositoryMenu={openRepositoryMenu}
                onMutate={mutate}
                onInput={input}
                onRefMenu={openRefMenu}
                brand={brand}
                actions={headerActions}
                onRemotes={() => setRemotesOpen(true)}
                onPublishRepository={() => setPublishing(true)}
                onCreatePullRequest={startPullRequest}
                onForcePush={forcePush}
                onView={(view) => {
                  showHistoryPanel();
                  repo.show(view);
                }}
                onPullRequest={showPull}
                pullsVersion={pullsVersion}
                onError={reportError}
                onDropOnBranch={dropOnBranch}
              />
              <RepositoryChecks
                policy={branchPolicy?.policy ?? null}
                onBranch={() => input('branch_create', 'New branch', 'Branch name')}
              />
              <OpeningFrame name={opening}>
                <main className="workspace" ref={workspace}>
                  <aside className="repository-sidebar">
                    <div
                      className="sidebar-tabs"
                      role="tablist"
                      aria-label="Repository panels"
                      onKeyDown={(event) => {
                        // Alt with the arrows goes back and forward instead.
                        if (event.altKey) return;
                        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                        event.preventDefault();
                        const tab =
                          event.key === 'Home'
                            ? 'changes'
                            : event.key === 'End'
                              ? 'branches'
                              : sidebarTab === 'changes'
                                ? 'branches'
                                : 'changes';
                        setSidebarTab(tab);
                        document.getElementById(`${tab}-tab`)?.focus();
                      }}
                    >
                      <TabHighlight active={sidebarTab} />
                      <button
                        id="changes-tab"
                        role="tab"
                        tabIndex={sidebarTab === 'changes' ? 0 : -1}
                        aria-selected={sidebarTab === 'changes'}
                        aria-controls="changes-panel"
                        onClick={showChanges}
                      >
                        Changes{' '}
                        <span className={`badge${changesArrived ? ' bumped' : ''}`}>
                          {snapshot.files.length}
                        </span>
                      </button>
                      <button
                        id="branches-tab"
                        role="tab"
                        tabIndex={sidebarTab === 'branches' ? 0 : -1}
                        aria-selected={sidebarTab === 'branches'}
                        aria-controls="branches-panel"
                        onClick={() => setSidebarTab('branches')}
                      >
                        Repository
                      </button>
                    </div>
                    <div
                      id="branches-panel"
                      role="tabpanel"
                      aria-labelledby="branches-tab"
                      hidden={sidebarTab !== 'branches'}
                    >
                      <Sidebar
                        snapshot={snapshot}
                        reference={repo.reference}
                        busy={!!repo.busy}
                        onReference={(reference) => {
                          repo.show({ reference });
                          setFile(null);
                        }}
                        onRefMenu={openRefMenu}
                        onDropCommit={dropCommitOnBranch}
                        onStash={setSelectedStash}
                        onInput={input}
                        onConfirm={confirm}
                        onGitHub={showGitHub}
                        onRemotes={() => setRemotesOpen(true)}
                        onLinked={() => setLinkedOpen(true)}
                        onApplyPatch={() => setPatching(true)}
                        onCleanup={() => setCleaning(true)}
                        onRecover={() => setRecovering(true)}
                        onInsights={() => setInsightsOpen(true)}
                      />
                    </div>
                    <div
                      id="changes-panel"
                      role="tabpanel"
                      aria-labelledby="changes-tab"
                      hidden={sidebarTab !== 'changes'}
                    >
                      {githubVisible ? (
                        <>
                          <div className="inspector-title">
                            <Github size={16} />
                            <h3>GitHub</h3>
                            <button
                              aria-label="Close GitHub panel"
                              onClick={() => setGithubVisible(false)}
                            >
                              <X size={16} />
                            </button>
                          </div>
                          {desktop ? (
                            <GitHubPanel
                              key={pullLinks}
                              path={repo.path}
                              snapshot={repo.snapshot}
                              viewer={auth.account?.login ?? null}
                              pullRequest={pullRequest}
                              onPullRequest={setPullRequest}
                              createRequest={pullRequestForm}
                              openTab={githubTab}
                              onIssueBranch={(issue) => {
                                input(
                                  'branch_create',
                                  `Branch for #${issue.number}`,
                                  'Branch name',
                                );
                                setDialogValue(issueBranch(issue));
                              }}
                              onCloseWithCommit={
                                amending
                                  ? undefined
                                  : (issue) => {
                                      setGithubVisible(false);
                                      setSelected(null);
                                      setComparing(null);
                                      updateDraft(snapshot.root, (draft) =>
                                        closeIssue(draft, issue.number),
                                      );
                                    }
                              }
                              finishPull={finishPull}
                              onApplyPatch={(patch) =>
                                mutate({ action: 'patch_apply', value: patch })
                              }
                              onCheckedOut={showSwitched}
                              onPullsChanged={() => setPullsVersion((count) => count + 1)}
                              onError={reportError}
                              onSettings={() => setDialog({ kind: 'settings' })}
                            />
                          ) : (
                            <p className="subtle-empty">GitHub is available in the desktop app.</p>
                          )}
                        </>
                      ) : selectedCommit ? (
                        <CommitInspector
                          key={selectedCommit.oid}
                          path={repo.path}
                          commit={selectedCommit}
                          authorAvatar={avatarFor(selectedCommit)}
                          account={auth.account}
                          details={details}
                          onFile={setFile}
                          onClose={() => setSelected(null)}
                          onError={reportError}
                          onCopy={menuActions.copy}
                          onHistory={showFileHistory}
                          onBlame={showBlame}
                          onRestore={(path, oid) =>
                            confirm(
                              'Restore this version?',
                              `Put ${displayPath(path)} back as it was in ${oid.slice(0, 7)}? If the file is there now, that version goes to the ${trashName()} first. Nothing is committed: the result appears in Changes.`,
                              { action: 'file_restore', value: path, base: oid },
                            )
                          }
                          editorName={chosenEditor}
                          blocked={
                            repo.busy
                              ? 'Wait for the current action to finish.'
                              : !!snapshot.operation &&
                                `Finish or abort the ${snapshot.operation} first.`
                          }
                        />
                      ) : comparing ? (
                        <CompareView
                          key={`${comparing.base}..${comparing.head ?? ''} ${!!comparing.direct}`}
                          path={repo.path}
                          base={comparing.base}
                          head={comparing.head}
                          direct={comparing.direct}
                          selectedPath={file?.source === 'compare' ? file.file.path : undefined}
                          onFile={setFile}
                          onCommit={setSelected}
                          onSwap={() =>
                            comparing.head !== null &&
                            setComparing({
                              ...comparing,
                              base: comparing.head,
                              head: comparing.base,
                            })
                          }
                          onClose={() => {
                            setComparing(null);
                            if (file?.source === 'compare') setFile(null);
                          }}
                        />
                      ) : (
                        <ChangesPanel
                          editorName={chosenEditor}
                          onStashFiles={(paths) => {
                            setDialogValue('');
                            setDialog({
                              kind: 'input',
                              action: 'stash_save',
                              title:
                                paths.length === 0
                                  ? 'Stash all changes'
                                  : paths.length === 1
                                    ? `Stash ${paths[0]}`
                                    : `Stash ${paths.length} files`,
                              placeholder: 'A note for later',
                              paths,
                            });
                          }}
                          onFileHistory={showFileHistory}
                          onBlame={showBlame}
                          onStashes={() => setSelectedStash(snapshot.stashes[0]?.name ?? null)}
                          onError={reportError}
                          key={snapshot.root}
                          snapshot={snapshot}
                          selection={commitSelection}
                          selectedPath={file?.file.path}
                          avatarUrl={auth.account?.avatarUrl}
                          commits={commits}
                          avatarFor={avatarFor}
                          busy={!!repo.busy}
                          onFile={setFile}
                          onMutate={mutate}
                          onConfirm={confirm}
                          draft={drafts[snapshot.root] ?? emptyDraft}
                          onDraft={(change) =>
                            updateDraft(snapshot.root, (draft) => ({ ...draft, ...change }))
                          }
                          lastCommit={undoable}
                          onUndo={() => undoable && menuActions.undoCommit(undoable)}
                          onAmend={() => undoable && menuActions.amendCommit(undoable)}
                          amending={amending}
                          onCancelAmend={() => setAmending(null)}
                          onPull={() => void mutate({ action: 'pull' })}
                        />
                      )}
                    </div>
                  </aside>
                  <div
                    role="separator"
                    aria-label="Resize sidebar"
                    className="resize-handle"
                    onPointerDown={resize}
                  />
                  <section className="center-panel">
                    <OpeningFrame action="Switching to" name={switching}>
                      <div className="history-view" hidden={!!file || !!blameFile}>
                        <div className="history-toolbar">
                          <div className="history-title">
                            <GitCommitHorizontal size={18} />
                            <h2>
                              {repo.historyFile
                                ? `History of ${displayPath(repo.historyFile)}`
                                : repo.reference
                                  ? repo.reference.replace(/^refs\/(heads|remotes|tags)\//, '')
                                  : 'Commit history'}
                            </h2>
                            {repo.historyFile && (
                              <button
                                className="history-clear"
                                onClick={() => repo.show({ historyFile: '' })}
                              >
                                Show all history
                              </button>
                            )}
                            {!repo.historyFile && repo.reference && (
                              <button
                                className="history-clear"
                                onClick={() => repo.show({ reference: '' })}
                              >
                                Show all branches
                              </button>
                            )}
                            {!repo.historyFile && !repo.reference && hiddenNames.length > 0 && (
                              <button
                                className="history-clear"
                                data-tooltip={hiddenNames
                                  .map((name) => shortRef(name).replace(/\/\*$/, ' (all)'))
                                  .join(', ')}
                                onClick={() => showAll(snapshot.root)}
                              >
                                {hiddenNames.length} hidden · Show all
                              </button>
                            )}
                          </div>
                          <div className="search-input search-field">
                            <Search size={14} />
                            <input
                              id="history-search"
                              value={query}
                              onChange={(event) => setQuery(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' && query) {
                                  event.preventDefault();
                                  setFindStep({ by: event.shiftKey ? -1 : 1 });
                                } else if (event.key === 'Escape') {
                                  event.preventDefault();
                                  if (query) setQuery('');
                                  else event.currentTarget.blur();
                                }
                              }}
                              placeholder="Find a commit…"
                              aria-label="Find a commit"
                              aria-describedby="history-search-help"
                            />
                            <span id="history-search-help" hidden>
                              Enter goes to the next match, Shift+Enter to the previous one, and
                              Escape clears the search.
                            </span>
                            {query ? (
                              <button
                                className="search-clear"
                                aria-label="Clear search"
                                data-tooltip="Clear · Esc"
                                onClick={() => {
                                  setQuery('');
                                  document.getElementById('history-search')?.focus();
                                }}
                              >
                                <X size={13} />
                              </button>
                            ) : (
                              <kbd>{shortcutKeys('find').join(' ')}</kbd>
                            )}
                          </div>
                          <button
                            className={`history-filter-toggle${filtered ? ' active' : ''}`}
                            aria-label="Filter history by author or date"
                            aria-pressed={filtersShown}
                            data-tooltip="Filter by author or date"
                            onClick={() => setFiltersShown((shown) => !shown)}
                          >
                            <ListFilter size={15} />
                          </button>
                          {snapshot.undo && (
                            <button
                              className="undo-operation"
                              data-tooltip={`Undo ${snapshot.undo.label} · ${snapshot.undo.detail}`}
                              aria-label={`Undo ${snapshot.undo.label}`}
                              disabled={!!repo.busy || !!snapshot.operation}
                              onClick={undoLastOperation}
                            >
                              <Undo2 size={16} />
                            </button>
                          )}
                          <button
                            data-tooltip="Refresh repository"
                            aria-label="Refresh repository"
                            disabled={repo.loading}
                            onClick={() => void repo.refresh()}
                          >
                            <RefreshIcon size={15} busy={repo.loading} />
                          </button>
                        </div>
                        {(filtersShown || filtered) && (
                          <HistoryFilters
                            commits={commits}
                            value={filterChoice}
                            onChange={setFilterChoice}
                          />
                        )}
                        {snapshot.bisect && (
                          <BisectBar
                            bisect={snapshot.bisect}
                            found={culpritFound}
                            commits={commits}
                            busy={!!repo.busy}
                            onMutate={mutate}
                            onShow={(oid) => {
                              if (!commits.some((item) => item.oid === oid))
                                repo.show({ reference: oid });
                              setSelected(oid);
                              setSidebarTab('changes');
                              setGithubVisible(false);
                            }}
                          />
                        )}
                        <CommitGraph
                          density={appearance.density}
                          avatarFor={avatarFor}
                          onAuthorsVisible={wantAvatars}
                          commits={commits}
                          view={JSON.stringify([repo.path, repo.reference, repo.historyFile])}
                          references={snapshot.references}
                          unpushed={snapshot.unpushed}
                          arrived={repo.arrived}
                          rewritten={repo.rewritten}
                          culprit={culpritFound ? snapshot.bisect?.firstBad : null}
                          selected={selected}
                          // Scrolling only works while the graph is in view.
                          reveal={file || blameFile ? null : reveal}
                          onSelect={(oid) => {
                            setSelected(oid);
                            setSidebarTab('changes');
                            setGithubVisible(false);
                          }}
                          hasMore={repo.hasMore}
                          onLoadMore={repo.loadMore}
                          onSearchAll={(text, content, filter) =>
                            api.searchHistory(repo.path, text, content, filter)
                          }
                          filter={historyFilter}
                          picked={picked}
                          onPick={setPicked}
                          onFound={(commit) => {
                            // Not loaded yet: show history from that commit.
                            if (!commits.some((item) => item.oid === commit.oid))
                              repo.show({ reference: commit.oid });
                            setSelected(commit.oid);
                            setSidebarTab('changes');
                            setGithubVisible(false);
                          }}
                          loading={repo.loading}
                          query={query}
                          step={findStep}
                          onCommitMenu={(commit, event) => {
                            if (picked.length > 1 && picked.includes(commit.oid)) {
                              // History lists newest first; picks apply oldest first.
                              const chosen = commits
                                .filter((item) => picked.includes(item.oid))
                                .reverse();
                              menus.open(
                                event,
                                `Actions for ${chosen.length} commits`,
                                pickedMenu(chosen, snapshot, !!repo.busy, menuActions, () =>
                                  setPicked([]),
                                ),
                              );
                              return;
                            }
                            setPicked([]);
                            setSelected(commit.oid);
                            setSidebarTab('changes');
                            setGithubVisible(false);
                            menus.open(
                              event,
                              `Actions for commit ${commit.oid.slice(0, 7)}`,
                              commitMenu(commit, snapshot, !!repo.busy, menuActions, commits),
                            );
                          }}
                          onRefMenu={openRefMenu}
                          onDropCommit={dropCommitOnBranch}
                        />
                      </div>
                      {blameFile ? (
                        <BlameView
                          key={`${blameFile.oid} ${blameFile.file}`}
                          path={repo.path}
                          file={blameFile.file}
                          oid={blameFile.oid}
                          onCopy={menuActions.copy}
                          editor={editorFor(blameFile.file)}
                          onSelectCommit={(oid) => {
                            setBlameFile(null);
                            setSelected(oid);
                          }}
                          onClose={() => setBlameFile(null)}
                        />
                      ) : file?.source === 'conflict' ? (
                        <ConflictEditor
                          key={file.file.path}
                          path={file.file.path}
                          operation={snapshot.operation}
                          branch={snapshot.branch}
                          busy={!!repo.busy}
                          load={() => api.conflictFile(repo.path, file.file.path)}
                          onMutate={mutate}
                          onConfirm={confirm}
                          onClose={() => setFile(null)}
                        />
                      ) : (
                        file && (
                          <DiffViewer
                            options={diffOptions}
                            onOptions={(options) => {
                              setDiff(null);
                              setDiffOptions(options);
                            }}
                            onDiscardLines={(lines, what) =>
                              confirm(
                                'Discard changes?',
                                `Discard ${what} of ${displayPath(file.file.path)}? The file goes back to its committed version for those lines. This cannot be undone.`,
                                {
                                  action: 'discard_lines',
                                  value: file.file.path,
                                  hunks: [
                                    {
                                      path: file.file.path,
                                      exclude: [],
                                      lines: Object.entries(lines).map(([hunk, offsets]) => ({
                                        hunk,
                                        lines: offsets,
                                      })),
                                    },
                                  ],
                                },
                              )
                            }
                            onHistory={showFileHistory}
                            onBlame={showBlame}
                            editor={editorFor(file.file.path)}
                            selection={file}
                            counts={
                              file.source === 'commit' || file.source === 'compare'
                                ? file.file
                                : snapshot.files.find((change) => change.path === file.file.path)
                            }
                            diff={diff}
                            hunkChoice={hunkChoice}
                            onClose={() => setFile(null)}
                          />
                        )
                      )}
                    </OpeningFrame>
                    {statusBar}
                  </section>
                </main>
              </OpeningFrame>
            </>
          ) : (
            <OpeningFrame name={opening}>
              <Welcome
                auth={auth}
                recentRepositories={environment.settings.recentRepositories}
                remoteStatus={remoteStatus}
                onOpen={chooseRepository}
                onClone={() => clone()}
                onInitialize={initializeRepository}
                onRecent={openRepository}
                onRepositoryMenu={openRepositoryMenu}
                onGitHub={() => clone()}
              />
            </OpeningFrame>
          )}
          {!snapshot && statusBar}
          {selectedStash && snapshot && (
            <StashDialog
              key={snapshot.root}
              path={snapshot.root}
              initialName={selectedStash}
              stashes={snapshot.stashes}
              branch={snapshot.branch}
              busy={!!repo.busy}
              operation={snapshot.operation}
              mutationError={error}
              onMutate={mutate}
              onClose={() => setSelectedStash(null)}
            />
          )}
          {switchRequest && snapshot && (
            <Modal title="Switch branch" onClose={() => setSwitchRequest(null)}>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  // Make way for the progress. A new branch's name returns if it fails.
                  setSwitchRequest(null);
                  setDialog(null);
                  void mutate({ ...switchRequest, changes: switchMode }).then((done) => {
                    if (!done) setDialog((current) => current ?? dialog);
                    setSelected(null);
                    setFile(null);
                    setGithubVisible(false);
                    setSidebarTab('changes');
                  });
                }}
              >
                <p className="dialog-description">
                  You have changes on {snapshot.branch}. What would you like to do with them?
                </p>
                <div className="switch-options">
                  <label>
                    <input
                      type="radio"
                      name="changes"
                      value="stash"
                      checked={switchMode === 'stash'}
                      onChange={() => setSwitchMode('stash')}
                    />
                    <span>
                      <strong>Leave my changes on {snapshot.branch}</strong>
                      <small>
                        Your work will be saved in a named stash. Apply it from Repository when you
                        return.
                      </small>
                    </span>
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="changes"
                      value="move"
                      checked={switchMode === 'move'}
                      onChange={() => setSwitchMode('move')}
                    />
                    <span>
                      <strong>
                        Bring my changes to {shortRef(switchRequest.value ?? 'the new branch')}
                      </strong>
                      <small>
                        Your work will follow you to the destination. Conflicts can be resolved in
                        Changes.
                      </small>
                    </span>
                  </label>
                </div>
                <div className="modal-actions">
                  <button type="button" onClick={() => setSwitchRequest(null)}>
                    Cancel
                  </button>
                  <button className="primary" disabled={!!repo.busy}>
                    Switch branch
                  </button>
                </div>
              </form>
            </Modal>
          )}
          {linkedOpen && snapshot && (
            <LinkedDialog
              path={repo.path}
              snapshot={snapshot}
              busy={!!repo.busy}
              onMutate={mutate}
              onError={reportError}
              onOpen={(path) => {
                setLinkedOpen(false);
                void openRepository(path);
              }}
              onClose={() => setLinkedOpen(false)}
            />
          )}
          {deleting && snapshot?.root === deleting.snapshot.root && (
            <DeleteBranchDialog
              branch={deleting.branch}
              snapshot={deleting.snapshot}
              busy={!!repo.busy}
              onDelete={(copy) => void deleteBranch(deleting.snapshot.root, deleting.branch, copy)}
              onClose={() => setDeleting(null)}
            />
          )}
          {tagging && (
            <TagDialog
              title={tagging.title}
              base={tagging.base}
              busy={!!repo.busy}
              onMutate={mutate}
              onClose={() => setTagging(null)}
            />
          )}
          {patching && (
            <PatchDialog busy={!!repo.busy} onMutate={mutate} onClose={() => setPatching(false)} />
          )}
          {cherryPicking && snapshot && (
            <CherryPickDialog
              snapshot={snapshot}
              commits={cherryPicking.commits}
              branch={cherryPicking.branch}
              busy={!!repo.busy}
              onMutate={mutate}
              onClose={() => setCherryPicking(null)}
            />
          )}
          {rewording && repo.path && (
            <RewordDialog
              path={repo.path}
              commit={rewording}
              pushed={!!snapshot && isPushed(rewording, snapshot)}
              busy={!!repo.busy}
              onMutate={mutate}
              onClose={() => setRewording(null)}
            />
          )}
          {rewriting && snapshot && (
            <RewriteDialog
              commits={rewriting}
              branch={snapshot.branch}
              pushed={rewriting.filter((commit) => isPushed(commit, snapshot)).length}
              busy={!!repo.busy}
              onMutate={mutate}
              onClose={() => setRewriting(null)}
            />
          )}
          {publishing && snapshot && (
            <PublishRepositoryDialog
              root={snapshot.root}
              branch={snapshot.branch}
              busy={!!repo.busy}
              onMutate={mutate}
              onPublished={(created) => toast.success(`Published to ${created.fullName}.`)}
              onClose={() => setPublishing(false)}
            />
          )}
          {remotesOpen && snapshot && (
            <RemotesDialog
              snapshot={snapshot}
              busy={!!repo.busy}
              onMutate={mutate}
              onClose={() => setRemotesOpen(false)}
            />
          )}
          {protectedAction && (
            <Modal title="Protected branch" onClose={() => finishProtected(false)}>
              <div className="protected-branch-body">
                <p>
                  GitHub protects {branchPolicy?.branch ?? snapshot?.branch}.{' '}
                  {protectedAction.action === 'commit_selected'
                    ? 'A commit here may need to move to a new branch before you can publish it.'
                    : 'GitHub may reject this push until its branch rules are satisfied.'}
                </p>
                {!!branchPolicy?.policy.rules.length && (
                  <ul>
                    {policyLabels(branchPolicy.policy).map((label) => (
                      <li key={label}>{label}</li>
                    ))}
                  </ul>
                )}
                <p>
                  Rules and your permissions are enforced by GitHub. This warning does not grant a
                  bypass.
                </p>
              </div>
              <div className="modal-actions">
                <button onClick={() => finishProtected(false)}>Cancel</button>
                <button
                  onClick={() => {
                    finishProtected(false);
                    input('branch_create', 'New branch', 'Branch name');
                  }}
                >
                  Create new branch
                </button>
                <button className="primary" onClick={() => finishProtected(true)}>
                  {protectedAction.action === 'commit_selected' ? 'Commit here' : 'Try push'}
                </button>
              </div>
            </Modal>
          )}
          {missing && auth.account && (
            <Modal title={`Can’t find ${repositoryName(missing)}`} onClose={() => setMissing(null)}>
              <p className="dialog-description">
                There is no repository in <code>{displayPath(missing)}</code> any more. It may have
                been moved, renamed or deleted, or be on a drive that is not connected.
              </p>
              <div className="modal-actions">
                <button
                  onClick={() => {
                    setMissing(null);
                    void removeRepository(missing);
                  }}
                >
                  Remove from GitKitten
                </button>
                <button className="primary" onClick={() => void locateRepository(missing)}>
                  Locate…
                </button>
              </div>
            </Modal>
          )}
          {confirmSignOut && (
            <Modal title="Sign out of GitHub?" onClose={() => setConfirmSignOut(false)}>
              <p className="dialog-description">
                Signing out closes the open repository. You can sign in again at any time.
              </p>
              <div className="modal-actions">
                <button onClick={() => setConfirmSignOut(false)}>Cancel</button>
                <button
                  className="danger"
                  onClick={() => {
                    setConfirmSignOut(false);
                    void auth.signOut();
                  }}
                >
                  Sign out
                </button>
              </div>
            </Modal>
          )}
          {dialog?.kind === 'clone' && !switchRequest && (
            <CloneDialog
              initialUrl={dialog.remote}
              recentRepositories={environment.settings.recentRepositories}
              busy={dialogBusy}
              onClose={() => setDialog(null)}
              onClone={cloneInto}
            />
          )}
          {dialog?.kind === 'new' && !switchRequest && (
            <NewRepositoryDialog
              recentRepositories={environment.settings.recentRepositories}
              busy={dialogBusy}
              onClose={() => setDialog(null)}
              onCreate={createRepository}
            />
          )}
          {dialog && dialog.kind !== 'clone' && dialog.kind !== 'new' && !switchRequest && (
            <CommandDialog
              dialog={dialog}
              settings={environment.settings}
              auth={auth}
              gitVersion={environment.gitVersion}
              dialogValue={dialogValue}
              dialogBusy={dialogBusy}
              operationBusy={!!repo.busy}
              working={working}
              remotes={snapshot?.remotes}
              error={error}
              onSaveSettings={(settings) =>
                persistSettings({ gitExecutable: settings.gitExecutable })
              }
              onSaveEditor={(editor, editorPath) => persistSettings({ editor, editorPath })}
              onSaveGitHubServer={(githubHost, githubClientId) =>
                persistSettings({ githubHost, githubClientId })
              }
              onSaveNotifications={persistSettings}
              onSaveAppearance={async (appearance) => {
                setAppearancePreview(appearance);
                try {
                  await settingsStore.current!.update(appearance);
                } finally {
                  setAppearancePreview(null);
                }
              }}
              onError={reportError}
              onClose={closeDialog}
              onSubmit={submitDialog}
              onValue={setDialogValue}
            />
          )}
          {insightsOpen && snapshot && (
            <InsightsDialog
              commits={repo.commits}
              scope={
                repo.historyFile
                  ? displayPath(repo.historyFile)
                  : repo.reference.replace(/^refs\/(heads|remotes|tags)\//, '')
              }
              hasMore={repo.hasMore}
              loading={repo.loading}
              onLoadMore={repo.loadMore}
              onClose={() => setInsightsOpen(false)}
            />
          )}
          {recovering && snapshot && (
            <RecoverDialog
              path={repo.path}
              busy={!!repo.busy || !!snapshot.operation}
              onBranch={(commit) => {
                setRecovering(false);
                input(
                  'branch_create',
                  `Create branch at ${commit.oid.slice(0, 7)}`,
                  'recovered-work',
                  commit.oid,
                );
              }}
              onCherryPick={(commit) => {
                setRecovering(false);
                confirm(
                  'Cherry-pick lost commit?',
                  `Apply ${commit.oid.slice(0, 7)} (${commit.subject}) as a new commit on ${snapshot.branch}? If it conflicts, resolve the files and continue, or abort.`,
                  { action: 'cherry_pick', value: commit.oid },
                );
              }}
              onCopy={(oid) =>
                void navigator.clipboard
                  .writeText(oid)
                  .then(
                    () =>
                      showCopied('Copied the commit SHA.') ||
                      toast.success('Copied the commit SHA.'),
                  )
                  .catch(() => reportError('Could not copy to the clipboard.'))
              }
              onClose={() => setRecovering(false)}
            />
          )}
          {cleaning && snapshot && (
            <CleanupDialog
              path={repo.path}
              busy={!!repo.busy}
              onMutate={mutate}
              onClose={() => setCleaning(false)}
            />
          )}
          {blockedPull && snapshot && (
            <Modal
              title="Your changes are in the way"
              onClose={() => !repo.busy && setBlockedPull(null)}
            >
              <p className="dialog-description">
                The pull changes files you have edited but not committed. GitKitten can stash your
                changes, pull, and put them back. If both changed the same lines, you resolve the
                conflict in Changes, and the stash stays as a copy.
              </p>
              <div className="modal-actions">
                <button disabled={!!repo.busy} onClick={() => setBlockedPull(null)}>
                  Cancel
                </button>
                <button
                  className="primary"
                  disabled={!!repo.busy}
                  onClick={() =>
                    void mutate({ ...blockedPull, changes: 'move' })
                      .then((done) => {
                        if (done) recordFetch(snapshot.root);
                      })
                      .finally(() => setBlockedPull(null))
                  }
                >
                  {repo.busy && <Spinner />}
                  Stash, pull and reapply
                </button>
              </div>
            </Modal>
          )}
          {paletteOpen && (
            <CommandPalette items={paletteItems()} onClose={() => setPaletteOpen(false)} />
          )}
          <FolderDrop
            onFolder={(path) => setOpenRequest({ kind: 'folder', path })}
            onError={reportError}
          />
          <CredentialPrompt onError={reportError} />
          <QuitDialog onError={reportError} />
          {shortcutsOpen && <KeyboardShortcuts onClose={() => setShortcutsOpen(false)} />}
          <ContextMenu menu={menus.menu} onClose={menus.close} />
          <TooltipLayer />
          <LaunchScreen
            active={launching || sandboxHold}
            label={restoring ? `Opening ${repositoryName(restoring)}…` : 'Loading…'}
          />
        </div>
      </Suggestions>
    </CodeDisplayContext>
  );
}
