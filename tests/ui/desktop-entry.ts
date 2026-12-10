// This entry is served only by Playwright's intercepted index.html, never built.
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { emit } from '@tauri-apps/api/event';
import { demoCommits, demoSnapshot } from '../../src/demo';
import type {
  Commit,
  Mutation,
  Reference,
  Settings,
  StaleBranches,
  LostCommit,
} from '../../src/types';

const previewSource = `import React from 'react';
interface Props { title: string }
/* A multiline
   preview comment. */
export const Panel = ({ title }: Props) => <section className="panel">{title}</section>;
const literal = '<img src=x onerror="doNotExecute()">';
`;
const previewPatch = `diff --git a/Settings.tsx b/Settings.tsx
--- a/Settings.tsx
+++ b/Settings.tsx
@@ -1,2 +1,2 @@
-const title = 'Before';
+const title = 'After';
 export const Panel = () => <section>{title}</section>;
`;
const twoHunkPatch = `diff --git a/src/components/FlightBoard.tsx b/src/components/FlightBoard.tsx
--- a/src/components/FlightBoard.tsx
+++ b/src/components/FlightBoard.tsx
@@ -1,2 +1,2 @@
-const title = 'Departures';
+const title = 'Live departures';
 export const gates = 12;
@@ -40,2 +40,2 @@
 const refresh = 30;
-console.log('debug board');
+console.log('debug board', refresh);
`;
const imageData =
  'data:image/svg+xml;base64,' +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect x="8" y="8" width="80" height="80" rx="18" fill="#ad98ff"/></svg>',
  );
const largerImageData =
  'data:image/svg+xml;base64,' +
  btoa(
    `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="96"><circle cx="64" cy="48" r="40" fill="#8cc6a9"/><!--${'x'.repeat(2000)}--></svg>`,
  );

const state = {
  repositoryRemotes: null as Record<
    string,
    { owner: string; repo: string; remote: string } | null
  > | null,
  cloneRepositories: null as Record<string, unknown>[] | null,
  historyCommits: null as Commit[] | null,
  avatarsFrom: null as string | null,
  profileAvatar: null as string | null,
  menuActions: [] as string[],
  chooseMenuItem: (id: string) => emit('menu-action', id),
  historyReferences: null as Reference[] | null,
  largeHistory: false,
  largeDiff: false,
  /** Answer `history` with as many commits as it asks for, instead of all. */
  historyPages: false,
  branchPull: null as Record<string, unknown> | null,
  branchPolicy: {
    protected: false,
    rules: [] as string[],
    rulesAvailable: true,
    rulesTruncated: false,
  },
  mergeConflicts: [] as string[],
  settings: JSON.parse(sessionStorage.getItem('fixtureSettings') || 'null') as Settings | null,
  saveSettingsError: false,
  saveSettingsDelay: 0,
  issues: [
    {
      number: 12,
      title: 'Gate B7 is stuck',
      html_url: 'https://github.com/kitten/cat/issues/12',
      body: 'The gate never opens.',
      state: 'open',
      state_reason: null as string | null,
      user: { login: 'tabby-reviewer' },
      labels: [{ name: 'bug' }],
      assignees: [] as { login: string }[],
      comments: 1,
      updated_at: '2026-12-04T12:00:00Z',
    },
  ],
  issueSearches: [] as Record<string, unknown>[],
  pullSearches: [] as Record<string, unknown>[],
  alerts: { reviews: [], failing: [] } as Record<'reviews' | 'failing', unknown[]>,
  startedRuns: [] as unknown[],
  notices: [] as { title: unknown; body: unknown }[],
  externalUrls: [] as string[],
  issueWrites: [] as Record<string, unknown>[],
  /** What comments need beyond their text. */
  talk: { reactions: [], threads: [] } as Record<'reactions' | 'threads', any[]>,
  commentWrites: [] as Record<string, unknown>[],
  commentError: '',
  releases: [
    {
      id: 1,
      tag_name: 'v0.1.0',
      target_commitish: 'main',
      name: 'First flight',
      body: 'It **flies**.',
      draft: false,
      prerelease: false,
      html_url: 'https://github.com/kitten/cat/releases/tag/v0.1.0',
      created_at: '2026-12-01T12:00:00Z',
      published_at: '2026-12-01T12:00:00Z' as string | null,
      author: { login: 'kitten-developer' },
      assets: [] as unknown[],
    },
  ],
  releaseWrites: [] as Record<string, unknown>[],
  remoteTags: ['v0.1.0'],
  run: {
    id: 20_000_000_001,
    name: 'CI',
    display_title: 'Open gate B7',
    run_number: 41,
    event: 'push',
    head_branch: 'main',
    head_sha: 'c'.repeat(40),
    html_url: 'https://github.com/kitten/cat/actions/runs/20000000001',
    created_at: '2026-12-04T12:00:00Z',
    status: 'completed',
    conclusion: 'failure' as string | null,
  },
  jobs: [
    {
      id: 1,
      name: 'test',
      status: 'completed',
      conclusion: 'failure' as string | null,
      steps: [{ name: 'Run npm test', number: 1, status: 'completed', conclusion: 'failure' }],
    },
    { id: 2, name: 'lint', status: 'completed', conclusion: 'success' as string | null, steps: [] },
  ],
  identity: { name: 'Ada Kitten', email: 'ada@example.com' },
  openRequest: JSON.parse(sessionStorage.getItem('fixtureOpenRequest') || 'null') as unknown,
  links: { supported: true, enabled: false },
  workflowFiles: {
    '.github/workflows/ci.yml': 'on: push',
    '.github/workflows/deploy.yml':
      'on:\n  workflow_dispatch:\n    inputs:\n      gate:\n        description: Gate to open\n        required: true\n      level: { type: choice, options: [low, high], default: high }\n      dry: { description: Dry run, type: boolean, default: true }\n',
  } as Record<string, string>,
  runWrites: [] as Record<string, unknown>[],
  runError: '',
  jobLog: {
    text: '2026-12-04T12:00:00.0000000Z ##[group]Run npm test\n2026-12-04T12:00:01.0000000Z \u001b[31m1 failed\u001b[0m\n2026-12-04T12:00:02.0000000Z ##[error]Process completed with exit code 1.\n',
    truncated: true,
  },
  /** Repository reads wait for this, so a test decides when a slow one ends. */
  refreshHold: null as Promise<void> | null,
  refreshDelay: 0,
  /** Mutations wait for this, to show what is on screen meanwhile. */
  mutateHold: null as Promise<void> | null,
  activeRefreshReads: 0,
  maxRefreshReads: 0,
  emitRepositoryChange: () => emit('repository-changed', '/projects/cat'),
  emitFilesChange: () => emit('working-files-changed', '/projects/cat'),
  commitMessage: 'Fixture commit',
  fetchDelay: 0,
  /** Holds push, pull and clone requests open, to show their progress. */
  syncDelay: 0,
  /** Ends the held request with a cancelled error. */
  cancelTransfer: null as (() => void) | null,
  submoduleError: null as string | null,
  /** A plain pull fails because of local changes. */
  blockedPull: false,
  staleBranches: { base: 'main', branches: [] } as StaleBranches,
  lostCommits: [] as LostCommit[],
  dragFiles: (event: 'enter' | 'leave' | 'drop', paths: string[]) =>
    emit(`tauri://drag-${event}`, { paths, position: { x: 0, y: 0 } }),
  emitQuit: (running: string[]) => emit('quit-blocked', running),
  emitIdle: () => emit('work-finished'),
  quitAnswers: [] as string[],
  emitProgress: (path: string, phase: string, percent: number) =>
    emit('transfer-progress', { path, progress: { phase, percent, detail: '1 MiB | 2 MiB/s' } }),
  /** What GitHub has about the pull request, read in pages of 100. */
  reviews: [] as unknown[],
  lineComments: [] as unknown[],
  discussion: [] as unknown[],
  pullFiles: null as unknown[] | null,
  /** Files marked viewed on the pull request, and those changed since. */
  viewed: { viewed: [] as string[], dismissed: [] as string[], complete: true },
  allowAutoMerge: false,
  failViewed: false,
  failedResource: '',
  stashRemoved: false,
  stashDiffDelay: 0,
  connected: sessionStorage.getItem('fixtureSignedIn') === 'true',
  /** GitHub cannot be reached ('true') or never answers ('hang'). */
  offline: sessionStorage.getItem('fixtureOffline'),
  pending: false,
  cancelled: 0,
  polls: 0,
  openedUrls: [] as string[],
  mode: sessionStorage.getItem('fixtureMode') || 'success',
  credentialAnswered: false,
  updateMode: new URL(location.href).searchParams.get('updates') || 'disabled',
  updateChecks: 0,
  updateInstalls: 0,
  updateRestarts: 0,
  commands: [] as string[],
  /** Folders that are gone, and the one the folder window returns. */
  missing: [] as string[],
  chosenFolder: null as string | null,
  fileActions: [] as { file: string; action: string; line?: number }[],
  mutations: [] as Mutation[],
  branch: 'main',
  ahead: demoSnapshot.ahead,
  behind: demoSnapshot.behind,
  upstream: demoSnapshot.upstream,
  /** Commits the next background fetch of the open repository finds upstream. */
  incoming: 0,
  /** Counts other recent projects report, by path. */
  projectCounts: { '/projects/dog': { ahead: 0, behind: 4, dirty: false } } as Record<
    string,
    { ahead: number; behind: number }
  >,
  committedPaths: [] as string[],
  /** Changed files the snapshot reports as over GitHub's size limits. */
  largeFiles: [] as { path: string; size: number }[],
  /** A working tree with nothing changed, for actions that need one. */
  noChanges: false,
  operation: null as string | null,
  conflicts: false,
  pullWrites: [] as { owner: string; repo: string; request: Record<string, unknown> }[],
  /** Overrides merged into the pull request detail response. */
  pull: {} as Record<string, unknown>,
  conflictFile: {
    text: [
      'export const gates = [',
      '<<<<<<< HEAD',
      "  'A1',",
      '=======',
      "  'B1',",
      '>>>>>>> feature/flight-board',
      '];',
      '<<<<<<< HEAD',
      'export const open = true;',
      '=======',
      'export const open = false;',
      '>>>>>>> feature/flight-board',
      '',
    ].join('\n'),
    binary: false,
    tooLarge: false,
    ours: true,
    theirs: true,
  } as Record<string, unknown>,
};
const transfer = () =>
  new Promise<void>((resolve, reject) => {
    setTimeout(resolve, state.syncDelay);
    state.cancelTransfer = () => reject({ code: 'cancelled', message: 'Cancelled.' });
  }).finally(() => (state.cancelTransfer = null));
let finishCredentialOperation: (() => void) | null = null;
Object.assign(window, { __gitkittenTest: state, isTauri: true });

// The real desktop app knows its window and webview, which zooming reads.
mockWindows('main');
mockIPC(
  async (command, args: Record<string, unknown> = {}) => {
    state.commands.push(command);
    if (['repository', 'history'].includes(command) && (state.refreshDelay || state.refreshHold)) {
      state.activeRefreshReads++;
      state.maxRefreshReads = Math.max(state.maxRefreshReads, state.activeRefreshReads);
      await new Promise((resolve) => setTimeout(resolve, state.refreshDelay));
      await state.refreshHold;
      state.activeRefreshReads--;
    }
    switch (command) {
      case 'updater_configured':
        return state.updateMode !== 'disabled';
      case 'plugin:updater|check':
        state.updateChecks++;
        if (state.updateMode === 'offline') throw new Error('Network unavailable');
        if (state.updateMode === 'current') return null;
        return { rid: 77, version: '0.2.0', currentVersion: '0.1.0', rawJson: {} };
      case 'plugin:updater|download_and_install':
        state.updateInstalls++;
        if (state.updateMode === 'bad-signature') throw new Error('Invalid update signature');
        return;
      case 'plugin:resources|close':
        return;
      case 'plugin:process|restart':
        state.updateRestarts++;
        return;
      case 'environment':
        return {
          settings: state.settings ?? {
            gitExecutable: 'git',
            githubClientId: '',
            recentRepositories: ['/projects/cat'],
          },
          gitVersion: 'git version 2.50.0',
          gitError: null,
        };
      case 'remote_status': {
        const project = state.projectCounts[args.path as string];
        if (project) return { upstream: 'origin/main', ...project, fetched: !!args.fetch };
        if (args.fetch && state.incoming) state.behind = state.incoming;
        return {
          upstream: state.upstream,
          ahead: state.ahead,
          behind: state.behind,
          fetched: !!args.fetch,
        };
      }
      case 'repository':
        if (state.missing.includes(args.path as string))
          throw { code: 'missing_folder', message: `${args.path} is not a folder.` };
        return {
          ...demoSnapshot,
          stashes: state.stashRemoved ? [] : demoSnapshot.stashes,
          root: args.path,
          branch: state.branch,
          ahead: state.ahead,
          behind: state.behind,
          upstream: state.upstream,
          operation: state.operation,
          largeFiles: state.largeFiles,
          references: (state.historyReferences ?? demoSnapshot.references).map((ref) => ({
            ...ref,
            current: ref.name === `refs/heads/${state.branch}`,
          })),
          files: (state.noChanges
            ? []
            : state.mode === 'file-status-preview'
              ? [
                  { path: 'added.ts', originalPath: null, index: 'A', worktree: ' ' },
                  { path: 'deleted.ts', originalPath: null, index: ' ', worktree: 'D' },
                ]
              : state.mode === 'syntax-preview'
                ? [
                    { path: 'src/Panel.tsx', originalPath: null, index: '?', worktree: '?' },
                    { path: 'src/Settings.tsx', originalPath: null, index: 'M', worktree: 'M' },
                  ]
                : state.mode === 'image-preview'
                  ? [
                      { path: 'added.png', originalPath: null, index: '?', worktree: '?' },
                      { path: 'modified.png', originalPath: null, index: 'M', worktree: 'M' },
                      { path: 'unknown.dat', originalPath: null, index: '?', worktree: '?' },
                    ]
                  : demoSnapshot.files
          )
            .concat(
              state.conflicts
                ? [{ path: 'src/Gate.tsx', originalPath: null, index: 'U', worktree: 'U' }]
                : [],
            )
            .filter((file) => !state.committedPaths.includes(file.path)),
        };
      case 'file_diff':
        if (state.largeDiff)
          return {
            text:
              '@@ -0,0 +1,50000 @@\n' +
              // The last, unrendered line is the widest; every row must span it.
              Array.from({ length: 50000 }, (_, i) =>
                i === 49999
                  ? `+const row50000 = '${'x'.repeat(400)}';`
                  : `+const row${i + 1} = ${i};`,
              ).join('\n'),
            binary: false,
            truncated: false,
          };
        if (state.mode === 'file-status-preview') {
          const deleted = args.file === 'deleted.ts';
          return {
            text: deleted
              ? 'diff --git a/deleted.ts b/deleted.ts\ndeleted file mode 100644\n--- a/deleted.ts\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-export const deleted = true;\n-export const count = 1;\n'
              : 'diff --git a/added.ts b/added.ts\nnew file mode 100644\n--- /dev/null\n+++ b/added.ts\n@@ -0,0 +1,2 @@\n+export const added = true;\n+export const count = 1;\n',
            binary: false,
            truncated: false,
          };
        }

        if (args.source === 'stash' && args.file === 'src/Settings.tsx' && state.stashDiffDelay)
          await new Promise((resolve) => setTimeout(resolve, state.stashDiffDelay));
        if (args.source === 'stash' && args.file === 'saved-new.txt')
          return {
            text: 'diff --git a/saved-new.txt b/saved-new.txt\nnew file mode 100644\n--- /dev/null\n+++ b/saved-new.txt\n@@ -0,0 +1 @@\n+Saved new file\n',
            binary: false,
            truncated: false,
          };

        if (args.file === 'unknown.dat')
          return {
            text: 'Binary file — no text preview available.',
            binary: true,
            truncated: false,
          };
        if (state.mode === 'image-preview')
          return {
            text: '',
            binary: true,
            truncated: false,
            image: {
              before: args.source === 'untracked' ? null : imageData,
              // The changed image is bigger, so its size difference can be checked.
              after: args.source === 'untracked' ? imageData : largerImageData,
            },
          };
        if (state.mode === 'hunks' && args.source === 'working')
          return { text: twoHunkPatch, binary: false, truncated: false };
        return {
          text: args.source === 'untracked' ? previewSource : previewPatch,
          binary: false,
          truncated: false,
        };
      case 'conflict_file':
        return state.conflictFile;
      case 'stash_details':
        if (state.stashRemoved)
          throw { code: 'invalid_request', message: 'Stash no longer exists.' };
        return {
          oid: 'a'.repeat(40),
          message: 'WIP: a quieter terminal',
          files: [
            {
              path: 'src/Settings.tsx',
              index: 'M',
              worktree: ' ',
              originalPath: null,
              additions: 1,
              deletions: 1,
            },
            {
              path: 'saved-new.txt',
              index: 'A',
              worktree: ' ',
              originalPath: null,
              additions: 1,
              deletions: 0,
            },
          ],
        };
      case 'commit_details':
        return {
          message: state.commitMessage,
          files: [
            {
              path: 'src/Settings.tsx',
              originalPath: null,
              index: 'M',
              worktree: ' ',
              additions: 12,
              deletions: 3,
            },
          ],
        };
      case 'merge_count':
        return 1;
      case 'github_branch_pull':
        return state.branchPull;
      case 'github_branch_policy':
        return state.branchPolicy;
      case 'merge_preflight':
        return {
          head: demoSnapshot.references.find((ref) => ref.current)?.oid,
          target: demoSnapshot.references.find((ref) => ref.name === args.target)?.oid,
          clean: !state.mergeConflicts.length,
          count: state.mergeConflicts.length,
          files: state.mergeConflicts,
        };
      case 'history':
        if (state.historyPages) return state.historyCommits!.slice(0, args.limit as number);
        if (state.historyCommits) return state.historyCommits;
        if (state.largeHistory)
          return Array.from({ length: 50000 }, (_, i) => ({
            ...demoCommits[0],
            oid: i.toString(16).padStart(40, '0'),
            parents: i < 49999 ? [(i + 1).toString(16).padStart(40, '0')] : [],
            subject: `Large history commit ${i}`,
          }));
        return state.mode === 'unborn-head' ? [] : demoCommits;
      case 'commit_github':
        if (state.mode === 'unpublished-commit') throw { message: 'Not found' };
        return {
          login: state.profileAvatar ? null : 'kitten-developer',
          avatarUrl: state.profileAvatar ? null : 'https://avatars.githubusercontent.com/u/123?v=4',
          verified: state.mode === 'verified-commit',
        };
      case 'set_menu_actions':
        state.menuActions = args.actions as string[];
        return;
      case 'author_avatars':
        // An author who is not among the default branch's latest commits.
        if (state.avatarsFrom)
          return args.from === state.avatarsFrom
            ? { 'branch@example.com': 'https://avatars.githubusercontent.com/u/456?v=4' }
            : {};
        return { 'developer@example.com': 'https://avatars.githubusercontent.com/u/123?v=4' };
      case 'author_avatar':
        return state.profileAvatar;
      case 'file_action':
        state.fileActions.push({
          file: args.file as string,
          action: args.action as string,
          ...(args.line === undefined ? {} : { line: args.line as number }),
        });
        return;
      case 'stale_branches':
        return state.staleBranches;
      case 'lost_commits':
        return state.lostCommits;
      case 'mutate':
        state.mutations.push(args.request as Mutation);
        await state.mutateHold;
        if (
          state.blockedPull &&
          (args.request as Mutation).action === 'pull' &&
          !(args.request as Mutation).changes
        )
          throw {
            code: 'git_failed',
            message:
              'error: Your local changes to the following files would be overwritten by merge:\n\tsrc/Settings.tsx\nPlease commit your changes or stash them before you merge.\nAborting',
          };
        if (['stash_pop', 'stash_drop'].includes((args.request as Mutation).action)) {
          if (state.mode === 'stash-conflict')
            throw {
              code: 'git_failed',
              message: 'CONFLICT: Resolve the saved changes. The stash is kept for recovery.',
            };
          state.stashRemoved = true;
        }
        if ((args.request as Mutation).action === 'fetch' && state.fetchDelay)
          await new Promise((resolve) => setTimeout(resolve, state.fetchDelay));
        if (['push', 'pull'].includes((args.request as Mutation).action) && state.syncDelay)
          await transfer();
        if ((args.request as Mutation).action === 'commit_selected') {
          state.committedPaths.push(...((args.request as Mutation).paths || []));
          state.ahead++;
        }
        if ((args.request as Mutation).action === 'checkout')
          state.branch = (args.request as Mutation).value!;
        if ((args.request as Mutation).action === 'push') state.ahead = 0;
        if ((args.request as Mutation).action === 'pull') state.behind = 0;
        if (
          ['operation_continue', 'operation_abort', 'operation_skip'].includes(
            (args.request as Mutation).action,
          )
        ) {
          state.operation = null;
          state.conflicts = false;
        }
        if (
          ['stage', 'conflict_resolve', 'conflict_take'].includes((args.request as Mutation).action)
        )
          state.conflicts = false;
        if (state.mode === 'conflict' && (args.request as Mutation).action === 'cherry_pick') {
          state.operation = 'cherry-pick';
          state.conflicts = true;
          throw { code: 'git_failed', message: 'error: could not apply 0000061... CONFLICT' };
        }
        if (state.mode === 'credential') {
          const complete = new Promise<void>((resolve) => {
            finishCredentialOperation = resolve;
          });
          await emit('credential-request', {
            id: 'fixture-credential',
            prompt: 'Password for Git:',
          });
          await complete;
        }
        return '';
      case 'quit':
        state.quitAnswers.push(args.when as string);
        return;
      case 'create_repository':
        if (state.syncDelay) await transfer();
        return { path: args.destination, submoduleError: state.submoduleError };
      case 'cancel_transfer': {
        const running = !!state.cancelTransfer;
        state.cancelTransfer?.();
        return running;
      }
      case 'credential_answer':
        state.credentialAnswered = args.value !== null;
        finishCredentialOperation?.();
        return;
      case 'watch_repository':
        return;
      case 'identity':
        return state.identity;
      case 'save_identity':
        state.identity = args.identity as typeof state.identity;
        return;
      case 'open_request': {
        const request = state.openRequest;
        state.openRequest = null;
        return request;
      }
      case 'github_links':
        return state.links;
      case 'save_github_links':
        state.links = { supported: true, enabled: args.enabled as boolean };
        return;
      case 'github_workflow_file':
        return args.branch === 'main' ? (state.workflowFiles[args.file as string] ?? null) : null;
      case 'signing':
        return { enabled: false, format: 'openpgp', key: '' };
      case 'save_settings':
        if (state.saveSettingsDelay)
          await new Promise((resolve) => setTimeout(resolve, state.saveSettingsDelay));
        if (state.saveSettingsError) throw { code: 'io', message: 'Settings write failed.' };
        state.settings = args.settings as Settings;
        sessionStorage.setItem('fixtureSettings', JSON.stringify(state.settings));
        return;
      case 'github_get':
        if (args.resource === 'user') {
          if (state.mode === 'expired-session')
            throw { code: 'github_expired', message: 'GitHub session expired.' };
          if (state.connected && state.offline === 'hang') await new Promise(() => {});
          if (state.connected && state.offline)
            throw { code: 'network', message: 'error sending request' };
          if (!state.connected) throw { code: 'github_signed_out', message: 'Sign in to GitHub.' };
          return {
            login: 'kitten-developer',
            id: 42,
            avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4',
          };
        }
        if (state.mode === 'rate-limit')
          throw {
            code: 'github_access',
            message: 'API rate limit exceeded (HTTP 403). Try again later.',
          };
        if (args.resource === 'repos') {
          if (state.cloneRepositories)
            return state.cloneRepositories.slice(
              (Number(args.page) - 1) * 50,
              Number(args.page) * 50,
            );
          if (args.resource === 'repos')
            return Array.from({ length: args.page === 1 ? 50 : 1 }, (_, index) => ({
              id: index,
              full_name: `kitten/private-${args.page}-${index}`,
              private: true,
              clone_url: `https://github.com/kitten/private-${index}.git`,
              ssh_url: `git@github.com:kitten/private-${index}.git`,
              description: 'Internal repository',
            }));
        }
        if (args.resource === 'repo')
          return {
            default_branch: 'main',
            allow_merge_commit: false,
            allow_squash_merge: true,
            allow_rebase_merge: false,
            allow_auto_merge: state.allowAutoMerge,
          };
        if (args.resource === 'pull')
          return {
            number: args.number,
            title: 'A better flight board',
            html_url: `https://github.com/kitten/cat/pull/${args.number}`,
            body: 'Ready for review.',
            draft: false,
            state: 'open',
            merged: false,
            mergeable: true,
            mergeable_state: 'clean',
            additions: 3,
            deletions: 1,
            changed_files: 1,
            head: { ref: 'feature/board', sha: 'c'.repeat(40) },
            base: { ref: 'main' },
            user: { login: 'tabby-reviewer' },
            updated_at: '2026-12-04T12:00:00Z',
            ...state.pull,
          };
        if (args.resource === 'issues' || args.resource === 'issues_closed')
          return [
            ...state.issues.filter(
              (issue) => issue.state === (args.resource === 'issues' ? 'open' : 'closed'),
            ),
            { ...state.issues[0], number: 7, title: 'A better flight board', pull_request: {} },
          ];
        if (args.resource === 'issue')
          return structuredClone(
            state.issues.find((issue) => issue.number === args.number) ?? { number: args.number },
          );
        if (args.resource === 'releases') return structuredClone(state.releases);
        if (args.resource === 'labels')
          return ['bug', 'gates', 'good first issue'].map((name) => ({ name }));
        if (args.resource === 'assignees')
          return ['kitten-developer', 'tabby-reviewer', 'calico'].map((login) => ({ login }));
        if (args.resource === 'pulls_closed')
          return [
            {
              number: 5,
              title: 'An older board',
              html_url: 'https://github.com/kitten/cat/pull/5',
              body: '',
              draft: false,
              state: 'closed',
              merged_at: '2026-12-01T12:00:00Z',
              head: { ref: 'feature/old' },
              user: { login: 'kitten-developer' },
              updated_at: '2026-12-01T12:00:00Z',
            },
          ];
        if (args.resource === state.failedResource)
          throw { code: 'github_access', message: 'Unavailable.' };
        {
          const pages: Record<string, unknown[] | null> = {
            pull_reviews: state.reviews,
            pull_comments: state.lineComments,
            pull_files: state.pullFiles,
            issue_comments: args.number === 7 ? state.discussion : null,
          };
          const items = pages[args.resource as string];
          if (items) return items.slice(((args.page as number) - 1) * 100).slice(0, 100);
        }
        if (args.resource === 'issue_comments')
          return [
            {
              id: 1,
              body: 'Only at gate B7.',
              user: { login: 'tabby-reviewer' },
              created_at: '2026-12-04T12:00:00Z',
            },
          ];
        if (args.resource === 'runs')
          return { total_count: 1, workflow_runs: [structuredClone(state.run)] };
        if (args.resource === 'workflows')
          return {
            workflows: [
              ...Object.keys(state.workflowFiles),
              'dynamic/pages/pages-build-deployment',
            ].map((path, index) => ({
              id: index + 1,
              name: path.replace(/.*\/|\.yml/g, ''),
              path,
              state: 'active',
            })),
          };
        if (args.resource === 'run_jobs')
          return { total_count: 2, jobs: structuredClone(state.jobs) };
        if (args.resource === 'pull_files')
          return [
            {
              filename: 'src/components/FlightBoard.tsx',
              status: 'modified',
              additions: 3,
              deletions: 1,
              patch:
                "@@ -1,2 +1,4 @@\n-const title = 'Departures';\n+const title = 'Live departures';\n+const gates = 12;\n+const late = 0;\n export default title;",
            },
          ];
        return [
          {
            number: 7,
            title: 'A better flight board',
            html_url: 'https://github.com/kitten/cat/pull/7',
            body: 'Ready for review.',
            draft: false,
            head: { ref: 'feature/board' },
            user: { login: 'kitten-developer' },
            updated_at: '2026-12-04T12:00:00Z',
          },
        ];
      case 'github_search_issues':
        state.issueSearches.push({ ...(args.filter as object), page: args.page });
        return { total_count: 1, items: [{ ...state.issues[0], title: 'A found issue' }] };
      case 'github_search_pulls':
        state.pullSearches.push({ ...(args.filter as object), page: args.page });
        // Like GitHub's search: an issue, without the branches.
        return {
          total_count: 1,
          items: [
            {
              number: 8,
              title: 'A found pull request',
              html_url: 'https://github.com/kitten/cat/pull/8',
              body: '',
              draft: false,
              state: 'open',
              user: null,
              updated_at: '2026-12-04T12:00:00Z',
              pull_request: { merged_at: null },
            },
          ],
        };
      case 'github_alerts':
        return structuredClone(state.alerts);
      case 'github_started_runs':
        return structuredClone(state.startedRuns);
      case 'notify':
        state.notices.push({ title: args.title, body: args.body });
        return;
      case 'open_external':
        state.externalUrls.push(args.url as string);
        return;
      case 'github_issue': {
        const request = args.request as Record<string, any>;
        state.issueWrites.push(request);
        if (request.action === 'comment')
          return {
            id: 2,
            body: request.body,
            user: { login: 'kitten-developer' },
            created_at: '2026-12-05T12:00:00Z',
          };
        const existing = state.issues.find((issue) => issue.number === request.number);
        if (existing && request.action === 'label') {
          existing.labels = existing.labels.filter((label) => label.name !== request.label);
          if (!request.remove) existing.labels.push({ name: request.label });
          return structuredClone(existing.labels);
        }
        if (existing && request.action === 'assign') {
          existing.assignees = request.remove ? [] : [{ login: request.login }];
          return structuredClone(existing);
        }
        const issue = {
          ...(existing ?? { ...state.issues[0], number: 13, comments: 0, labels: [] }),
          ...(request.action === 'create' ? { title: request.title, body: request.body } : {}),
          state: request.action === 'close' ? 'closed' : 'open',
          state_reason: request.reason ?? null,
        };
        state.issues = [issue, ...state.issues.filter((item) => item.number !== issue.number)];
        return issue;
      }
      case 'github_talk':
        return structuredClone(state.talk);
      case 'github_comment': {
        const request = args.request as Record<string, any>;
        state.commentWrites.push(request);
        if (state.commentError) throw { code: 'github_access', message: state.commentError };
        if (request.action !== 'resolve') return null;
        const thread = state.talk.threads.find((item) => item.id === request.thread);
        Object.assign(thread, {
          resolved: request.resolved,
          resolvedBy: request.resolved ? 'kitten-developer' : null,
        });
        return structuredClone(thread);
      }
      case 'github_has_tag':
        return state.remoteTags.includes(args.tag as string);
      case 'github_release': {
        const request = args.request as Record<string, any>;
        state.releaseWrites.push(request);
        if (request.action === 'notes') return { name: request.tag, body: '* Generated' };
        if (request.action === 'delete_draft') {
          state.releases = state.releases.filter((item) => item.id !== request.id);
          return null;
        }
        const { tag, name, body, draft, prerelease } = request.release;
        const release = {
          ...state.releases[0],
          id: request.id ?? 2,
          tag_name: tag,
          name,
          body,
          draft,
          prerelease,
          published_at: draft ? null : '2026-12-08T12:00:00Z',
        };
        state.releases = [release, ...state.releases.filter((item) => item.id !== release.id)];
        return structuredClone(release);
      }
      case 'github_run':
        state.runWrites.push(args.request as Record<string, unknown>);
        if (state.runError) throw { code: 'github_request', message: state.runError };
        return null;
      case 'github_job_log':
        return state.jobLog;
      case 'github_viewed_files':
        return structuredClone(state.viewed);
      case 'github_pull': {
        const request = args.request as Record<string, unknown>;
        state.pullWrites.push({
          owner: args.owner as string,
          repo: args.repo as string,
          request,
        });
        if (request.action === 'merge')
          state.pull = { ...state.pull, merged: true, state: 'closed' };
        if (request.action === 'edit')
          state.pull = { ...state.pull, title: request.title, body: request.body };
        if (request.action === 'close') state.pull = { ...state.pull, state: 'closed' };
        if (request.action === 'reopen') state.pull = { ...state.pull, state: 'open' };
        if (request.action === 'draft') state.pull = { ...state.pull, draft: request.draft };
        if (request.action === 'auto_merge')
          state.pull = {
            ...state.pull,
            auto_merge: request.enable ? { merge_method: request.method } : null,
          };
        if (request.action === 'viewed' && state.failViewed)
          throw { code: 'github_access', message: 'Viewed marks are unavailable.' };
        if (request.action === 'viewed') {
          const others = state.viewed.viewed.filter((path) => path !== request.path);
          state.viewed = {
            ...state.viewed,
            viewed: request.viewed ? [...others, request.path as string] : others,
          };
        }
        if (request.action === 'reviewer')
          state.pull = {
            ...state.pull,
            requested_reviewers: request.remove ? [] : [{ login: request.login }],
          };
        if (request.action === 'reviewer') return state.pull;
        if (request.action === 'create')
          return {
            number: 8,
            title: request.title,
            html_url: 'https://github.com/kitten/cat/pull/8',
            body: request.body,
            draft: request.draft,
            head: { ref: request.head },
            user: { login: 'kitten-developer' },
            updated_at: '2026-12-04T12:00:00Z',
          };
        return {};
      }
      case 'unpushed_tags':
        return [];
      case 'search_history':
        return [];
      case 'commit_patch':
        return `From ${args.oid} Mon Sep 17 00:00:00 2001\nSubject: [PATCH] Fixture\n---\ndiff --git a/a b/a\n`;
      case 'github_remote':
        if (state.repositoryRemotes) return state.repositoryRemotes[String(args.path)] ?? null;
        return { owner: 'kitten', repo: 'cat', remote: 'origin' };
      case 'github_begin':
        state.pending = true;
        return {
          user_code: 'CATS-1234',
          verification_uri: 'https://github.com/login/device',
          expires_in: 600,
          interval: 0.1,
        };
      case 'github_poll':
        state.polls++;
        if (!state.pending) throw { message: 'Cancelled' };
        if (state.mode === 'pending') return { status: 'authorization_pending' };
        state.connected = true;
        sessionStorage.setItem('fixtureSignedIn', 'true');
        state.pending = false;
        return { status: 'connected' };
      case 'github_cancel':
        state.pending = false;
        state.cancelled++;
        return;
      case 'github_sign_out':
        state.connected = false;
        sessionStorage.removeItem('fixtureSignedIn');
        state.pending = false;
        return;
      case 'open_url':
        state.openedUrls.push(args.url as string);
        return;
      case 'plugin:dialog|open':
        return state.chosenFolder;
      default:
        throw new Error(`Unexpected desktop command: ${command}`);
    }
  },
  { shouldMockEvents: true },
);

await import('../../src/main');
