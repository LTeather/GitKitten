# Repository guidance

## Project

GitKitten is a local-first desktop Git client for Windows, macOS and Linux. The
frontend uses React 19, TypeScript and Vite; the native backend uses Rust and Tauri 2.
The product blends GitHub Desktop's focused change workflow with GitKraken's visual
graph and branch exploration; preserve that direction and GitKitten's own branding.

| Read                   | For                                                    |
| ---------------------- | ------------------------------------------------------ |
| `README.md`            | The public overview                                    |
| `docs/workflows.md`    | How users do each task                                 |
| `docs/development.md`  | The contributor entry point, checks and current limits |
| `docs/architecture.md` | How the frontend, bridge, backend and sandbox fit      |
| `docs/github.md`       | OAuth, Enterprise, GitHub rendering and notifications  |
| `docs/releases.md`     | Packaging, signing and releases                        |
| `docs/performance.md`  | Benchmarks and graph/diff performance                  |
| `docs/screenshots.md`  | Capturing README screenshots                           |

## Setup and commands

- Prerequisites: Node.js 24+, stable Rust (1.94+), Git 2.35+, and the platform's
  Tauri prerequisites.
- Install dependencies: `npm ci`.
- Desktop development: `npm run desktop` (applies `src-tauri/tauri.dev.conf.json`;
  release builds keep DevTools disabled).
- Browser preview: `npm run dev`, at `http://127.0.0.1:1420`. Outside Tauri the app
  runs against the in-memory sandbox in `src/sandbox/`, which simulates Git and GitHub
  with sample data. Never give browser mode real Git, filesystem or network access.
- Native packaging on the target OS: `npm run build:windows`, `npm run build:mac`,
  `npm run build:mac:arm64`, `npm run build:linux`. Automated packages target Windows
  x64, Apple Silicon macOS and Linux x64; Intel Mac support is paused.
  `npm run build` builds only the frontend.
- Side-by-side local test installers: `npm run build:local:windows`,
  `npm run build:local:mac`, `npm run build:local:linux`. They apply
  `src-tauri/tauri.local.conf.json` (separate identifier, no updater).

| Check                       | Command                                                                         |
| --------------------------- | ------------------------------------------------------------------------------- |
| TypeScript and Vitest       | `npm run check`                                                                 |
| Production frontend build   | `npm run build`                                                                 |
| Formatting                  | `npm run format:check` (`npm run format` for intentional fixes)                 |
| Browser tests               | `npx playwright install chromium`, then `npm run test:ui`                       |
| Rust formatting             | `cargo fmt --manifest-path src-tauri/Cargo.toml --check`                        |
| Rust tests                  | `cargo test --manifest-path src-tauri/Cargo.toml --locked`                      |
| Rust linting                | `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`     |
| Release and version scripts | `node --test scripts/*.test.mjs`                                                |
| Performance benchmark       | `node scripts/benchmark.mjs` (optional `--baseline`; see `docs/performance.md`) |
| README screenshots          | `npm run dev`, then `npm run screenshots` (see `docs/screenshots.md`)           |

The benchmark generates a disposable temporary repository without network access.

## Code map

### Shell, bridge and sandbox

| Location                                           | Responsibility                                               |
| -------------------------------------------------- | ------------------------------------------------------------ |
| `src/App.tsx`, `src/components/`                   | Window composition; UI panels, dialogs, graph and diff views |
| `src/api.ts`, `src/types.ts`                       | Typed desktop bridge and frontend models                     |
| `src-tauri/src/lib.rs`                             | Tauri commands, settings and service wiring                  |
| `src/sandbox/`                                     | Simulated Git/GitHub backend for the browser preview         |
| `src/demo.ts`                                      | Static sample snapshot used by test fixtures                 |
| `src/productionWebview.ts`, `src/app-version.d.ts` | Production browser guards and injected frontend version      |
| `src/components/CrashScreen.tsx`                   | What shows when the interface fails                          |
| `tests/ui/`                                        | Playwright interaction tests and mocked desktop IPC          |

### Repositories, history and diffs

| Location                                                             | Responsibility                                                    |
| -------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `src/hooks/useRepository.ts`                                         | Repository navigation, refreshes and mutation state               |
| `src-tauri/src/git.rs`                                               | Git execution, parsing, serialized mutations and signature checks |
| `src-tauri/src/repository_watch.rs`                                  | Debounced repository and linked-worktree watching                 |
| `src/graph.ts`, `src/diff.ts`                                        | Pure algorithms with adjacent Vitest tests                        |
| `src/historyIndex.ts`                                                | Cached graph refs, search matches and viewport preparation        |
| `src/historyFilter.ts`, `src/components/HistoryFilters.tsx`          | Author and date filters for loaded and full-history search        |
| `src/hiddenRefs.ts`                                                  | Branches hidden from the graph on this device                     |
| `src/insights.ts`, `src/components/InsightsDialog.tsx`               | Commit activity and contributors over the loaded history          |
| `src/diffFind.ts`, `src/codeDisplay.ts`                              | Find in diff, change stepping, diff text size and wrapping        |
| `src/visits.ts`, `src/hooks/useVisits.ts`                            | Back and forward through viewed commits and files                 |
| `src/syntax.ts`, `scripts/file-icons.mjs`                            | Safe syntax tokens and bundled Material file icons                |
| `src/images.ts`, `src/components/ImageComparison.tsx`                | Image diffs with dimensions and size difference                   |
| `src-tauri/src/image_preview.rs`, `src-tauri/src/file_actions.rs`    | Bounded image previews and validated file actions                 |
| `src-tauri/src/paths.rs`, `src/paths.ts`                             | Reversible non-UTF-8 file names and their display                 |
| `src/avatars.ts`, `src/hooks/useAuthorAvatars.ts`                    | Sequential visible-author lookups and cached avatar state         |
| `src-tauri/src/starter.rs`, `src/components/NewRepositoryDialog.tsx` | New repositories with README, .gitignore and licence              |
| `src/components/FolderDrop.tsx`                                      | Opening a folder dropped on the window                            |

### Changes and commits

| Location                                                                                       | Responsibility                                                      |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `src/hooks/useCommitSelection.ts`, `src/fileSelection.ts`                                      | File/hunk/line commit selection and range selection                 |
| `src-tauri/src/selected_commit.rs`                                                             | Temporary-index commits and preservation of unchecked staging       |
| `src/fileTree.ts`                                                                              | Changed files grouped into folders, and the remembered layout       |
| `src/commitDraft.ts`                                                                           | Per-repository commit messages, kept across restarts                |
| `src/coauthors.ts`, `src/conventions.ts`                                                       | Co-author trailers; Conventional Commits types, scopes and sign-off |
| `src-tauri/src/templates.rs`, `src/hooks/useTemplates.ts`, `src/components/TemplatePicker.tsx` | Pull request, issue and commit message templates read at HEAD       |

### Branches, history editing and recovery

| Location                                                              | Responsibility                                                   |
| --------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `src/workflows.ts`, `src/branches.ts`, `src/dragging.ts`              | Rewrite/publish rules, branch ordering and drag actions          |
| `src/menus.ts`, `src/sync.ts`                                         | Context-menu rules and the sync action                           |
| `src-tauri/src/history_tools.rs`                                      | Operation undo, bisect, patches and Trash-backed discards        |
| `src-tauri/src/recovery.rs`, `src/components/RecoverDialog.tsx`       | Commits only the reflog still reaches, and bringing them back    |
| `src-tauri/src/branch_cleanup.rs`, `src/components/CleanupDialog.tsx` | Finding and deleting merged or abandoned local branches          |
| `src/branchDeletion.ts`, `src/components/DeleteBranchDialog.tsx`      | Deleting one branch, its remote copy and the lost-commit warning |
| `src/branchPolicy.ts`, `src/hooks/useBranchPolicy.ts`                 | GitHub branch-protection checks and warning state                |

### Merging and conflicts

| Location                                                          | Responsibility                                                         |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `src-tauri/src/conflicts.rs`                                      | Conflict reads, stale-content guards and resolution writes             |
| `src/mergeDiff.ts`, `src/mergeNavigation.ts`, `src/wordDiff.ts`   | Bounded three-way comparisons, line correspondence and word highlights |
| `src/components/CodeEditor.tsx`, `src/components/MergeSource.tsx` | Text-only syntax layers, line numbers and synchronized merge panes     |

### Transfers and remotes

| Location                                                | Responsibility                                          |
| ------------------------------------------------------- | ------------------------------------------------------- |
| `src-tauri/src/transfer.rs`, `src/hooks/useTransfer.ts` | Progress and cancelling for clone, fetch, pull and push |
| `src-tauri/src/credentials.rs`                          | Authenticated loopback ASKPASS bridge                   |
| `src/hooks/useRemoteStatus.ts`                          | Background fetch status                                 |

### GitHub

| Location                                                                                  | Responsibility                                                    |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `src-tauri/src/github.rs`                                                                 | GitHub device OAuth, API access and OS-vault storage              |
| `src/hooks/useGitHubAuth.ts`, `src/account.ts`                                            | Frontend account lifecycle and the remembered offline profile     |
| `src/github.ts`                                                                           | PR policies                                                       |
| `src/hooks/useBranchPull.ts`, `src/components/PullRequestBadge.tsx`                       | The current branch's pull request, its checks and re-running them |
| `src/comments.ts`, `src/hooks/useTalk.ts`, `src-tauri/src/github/comments.rs`             | Comment changes, reactions and review threads                     |
| `src/reviewDraft.ts`                                                                      | Line comments waiting to be sent with a review                    |
| `src/suggestions.ts`                                                                      | Suggested-change blocks and the guarded patch that applies one    |
| `src/paging.ts`, `src/components/Comment.tsx`                                             | Bounded loading of comments and their shared display              |
| `src/markdown.ts`, `src/components/Markdown.tsx`                                          | GitHub Markdown as React elements, and its link rules             |
| `src/issues.ts`, `src/components/IssuesPanel.tsx`, `src/components/ActionsPanel.tsx`      | GitHub issues, workflow runs, live progress and coloured job logs |
| `src/hooks/useNow.ts`                                                                     | A clock that ticks only while something is running                |
| `src/workflowInputs.ts`, `src/components/RunWorkflow.tsx`                                 | Starting workflows with `workflow_dispatch` inputs                |
| `src/releases.ts`, `src/components/ReleasesPanel.tsx`, `src-tauri/src/github/releases.rs` | GitHub releases and their tags                                    |
| `src/security.ts`, `src/components/SecurityPanel.tsx`, `src-tauri/src/github/security.rs` | Read-only Dependabot and code scanning alerts                     |
| `src/components/ToggleList.tsx`, `src/hooks/useRepositoryNames.ts`                        | Reviewer, label and assignee editing                              |
| `src/suggest.ts`, `src/components/SuggestField.tsx`                                       | Issue and people suggestions in message fields                    |
| `src/components/ItemCard.tsx`, `src/components/LabelChips.tsx`                            | Shared cards and label colours of the GitHub lists                |
| `src/components/Pagination.tsx`                                                           | Shared paginated GitHub lists                                     |
| `src/alerts.ts`, `src/hooks/useAlerts.ts`                                                 | Review, check and workflow-run notifications                      |
| `src/mutes.ts`                                                                            | Workflows whose notifications are muted, stored on this device    |
| `src/inbox.ts`, `src/components/InboxButton.tsx`                                          | Items needing the user's attention, and what has been read here   |

### Navigation, preferences and lifecycle

| Location                                                     | Responsibility                                                      |
| ------------------------------------------------------------ | ------------------------------------------------------------------- |
| `src/shortcuts.ts`, `src/editors.ts`                         | Keyboard bindings and editor choices                                |
| `src/palette.ts`, `src/components/CommandPalette.tsx`        | Command palette search over menu actions, branches and repositories |
| `src/appMenu.ts`, `src-tauri/src/app_menu.rs`                | Fixed macOS menu actions shared with the command palette            |
| `src/components/ChoicePicker.tsx`                            | Shared themed choice menus, keyboard navigation and dismissal       |
| `src/pins.ts`, `src/pinRows.ts`                              | Pinned repositories and branches on this device, and moving them    |
| `src/activity.ts`, `src/components/WorkspaceDialog.tsx`      | Local operation metadata and named repository groups                |
| `src/settingsStore.ts`, `src/session.ts`                     | Serialized settings writes and per-repository view restoration      |
| `src/components/GitIdentity.tsx`                             | Global Git name and email                                           |
| `src-tauri/src/open_requests.rs`, `src/openRequests.ts`      | Folders and links opened from outside, single running copy          |
| `src-tauri/src/quitting.rs`, `src/components/QuitDialog.tsx` | Asking before closing while Git works                               |
| `src-tauri/src/background.rs`                                | Hiding the page and freeing memory while minimised on Windows       |

### Appearance and motion

| Location                                                                                               | Responsibility                                                               |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `src/appearance.ts`, `src/styles/_theme.scss`                                                          | Theme, accent tokens and semantic colours                                    |
| `src/styles/main.scss`, `src/styles/_base.scss`, `src/styles/_app.scss`                                | Single Sass entry point and ordered application styles                       |
| `src/styles/_motion.scss`, `src/hooks/useBrief.ts`                                                     | Motion tokens, animations, reduced motion and momentary feedback             |
| `src/motion.ts`, `src/hooks/useFold.ts`, `src/components/Fold.tsx`                                     | Scripted animations and sections that unfold                                 |
| `src/hooks/useSlide.ts`, `src/hooks/useChanged.ts`                                                     | Rows sliding to new places, and feedback when a value changes                |
| `src/hooks/useDeparture.ts`, `src/hooks/useNewKeys.ts`, `src/hooks/useGraphMotion.ts`, `src/copied.ts` | Rows leaving and arriving, history rows and labels moving, and the copy chip |

### Build, release and documentation tooling

| Location                                                            | Responsibility                                                   |
| ------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `scripts/`, `.github/workflows/`                                    | Branding, versioning, updater setup and CI/releases              |
| `scripts/app-version.mjs`, `scripts/tauri.mjs`                      | Shared tag-derived app version and native CLI wrapper            |
| `scripts/configure-release-signing.mjs`, `scripts/sign-windows.ps1` | Optional publisher signing, separate from updater signatures     |
| `scripts/release-local.mjs`                                         | Releases built and uploaded from local machines, without Actions |
| `scripts/screenshots.mjs`                                           | README and user-guide screenshots from the browser sandbox       |

## Implementation conventions

### Shared contracts and repository access

- Follow the existing component, hook and Rust service boundaries. Keep frontend
  bridge calls and their Rust command contracts in sync, including serialized
  field names and structured errors.
- Invoke Git directly with argument arrays. Never accept arbitrary shell commands
  from the UI. Preserve literal pathspec handling and path validation.
- Serialize repository mutations using the existing lock keyed by the common Git
  directory, so linked worktrees share a lock. Keep `GIT_OPTIONAL_LOCKS=0` for
  refresh reads and retain debounced filesystem notifications. The watcher reports
  `working-files-changed` only when no Git file changed, since that skips reading
  history; anything uncertain is `repository-changed`.
- Preserve request-generation guards so stale asynchronous results cannot replace
  the selected repository, commit or diff.
- Retain preview limits, binary-file handling and the sandbox boundary: the sandbox
  loads only outside Tauri and keeps every change in memory. When a Git or GitHub
  command changes, update its sandbox simulation to match.

### File names and paths

- File names may not be UTF-8. In Rust convert them with `paths.rs` (`from_bytes`,
  `os`, `join`), never lossily; show them in the UI through `displayPath`.
- Keep encoded path identity for requests, selections and comparisons; escaped
  display text must never be sent back as the actual path. Preserve the UTF-8
  repository-root requirement and explicit unsupported-path errors on Windows.

### Selection and commits

- Commit checkboxes choose working-tree files/hunks/lines; they are not a direct view of
  Git's index. Preserve the temporary-index commit flow, exact excluded-hunk
  validation, index locking and reconciliation of selected paths. Unchecked index
  entries and working files must survive. A commit that succeeds but fails index
  reconciliation must be reported without automatically retrying the commit.
- Preserve exact hunk and line validation. Line exclusions must keep paired
  replacements in order; partial discard changes only the working file, leaving
  the index alone. Never apply a patch derived from stale content.
- Non-default diff context or hidden whitespace is display-only: preserve existing
  selections and require the default three-line, whitespace-visible diff before
  line/hunk commit or discard actions.
- `skipHooks` applies to one commit and is never stored. Starter files never replace
  existing ones.
- Commit drafts are kept per repository in local storage (never in the sandbox) and
  clear when the user signs out, not when a session expires. Messages being amended are
  not stored. Restoring an undone message must not replace an existing draft; adding an
  issue-closing trailer must preserve text and avoid duplicate trailers. See
  `src/commitDraft.ts`.
- Templates are read from HEAD with size and count limits and used as text.
- Change totals cover all working-tree files, independently of filtering and commit
  selection. Keep the last-commit and amend subject above timing/actions in the compact
  composer.

### History, diffs and display

- Keep graph and diff rendering virtualized. Cache reference/search indexes between
  scrolls, retain original hunk/line identities and reuse unchanged commit arrays on
  refresh. Preserve comparison/highlighting fallbacks for large files; check
  `docs/performance.md` when changing these paths. The graph and the changed-file rows
  are memoized: pass them handlers through `useStableCallback`, and list every value
  they show as a dependency.
- Keep full-history search queries literal and bounded. History filters send only a
  validated author (at most 200 characters, no control characters) and `YYYY-MM-DD`
  dates; they reset when another repository opens. A chosen author replaces matching
  the query against authors.
- `commit_signature` only reads: it validates the OID, returns nothing for unsigned
  commits and reports `unknown` rather than failing when signing tools or keys are
  missing. GitHub's Verified state takes precedence over the local result.
- Hidden branches are device-local and only add validated `--exclude` options before
  `--branches`, `--remotes` and `--tags`; HEAD always stays in the history.
- Find in diff searches the parsed lines, never the rendered rows. Keep find literal and
  case-insensitive with `FIND_LIMIT`. Wrapped diffs are not virtualized, so keep
  `WRAP_LIMIT`. Changing text size, wrapping or find state must not change original
  hunk/line selection identities. Display preferences are saved through the settings
  queue, independently of unsaved Git-setting drafts.
- Back and forward (`src/visits.ts`) restore a place's history view, commit and file
  together, and skip places that no longer exist. They never change refs or files.
- Graph avatars are looked up only for published commits on screen, through the
  bounded, one-at-a-time `AvatarLookup` in `src/avatars.ts`.
- Syntax previews render token trees as text, never executable HTML. Keep image size
  and repository-path checks, and validate external file actions in Rust.

### Merging and conflicts

- Both conflict editor views must share stale-content and unresolved-marker guards.
  Three-way sources come from bounded index-stage reads. Sync scrolling must map
  through inserted/deleted lines; line/word highlights are bounded, text-only
  overlays and must not change the edited text or selection.
- Merge previews compare committed tips without changing refs, staging, working
  files or operation state. Keep the Git 2.38+ check and refresh previews when
  either tip changes. Branch-protection information is advisory and may be absent
  offline or without permissions; retain GitHub's authoritative write checks.

### Rewriting history and recovery

- Amend, undo, reset and reword must retain the backend's remote-reachability and
  expected-HEAD guards. Reword/rewrite of pushed history requires the explicit
  shared-history warning and confirmation; never set `force` silently.
- Rebase preserves merges. Plans spanning merges keep first-parent order and retain
  merge commits; all todo entries use validated commit IDs.
- The operation undo journal (`history_tools.rs`) must keep checking that its entry
  still applies, use `reset --keep`/`--soft` only, and refuse to drop pushed commits.
- Whole-file discards go to the system Trash first; tests must set `trash_dir` (see
  `test_service`) rather than use the real Trash. `file_restore` writes only the
  working file and moves the version it replaces to the Trash first.
- Patches are applied atomically with `git apply` from stdin, never with
  `--unsafe-paths`.
- `commit_fixup` rewrites unpushed commits without touching working files, and refuses
  entirely when the changes do not fit one of them.
- `lost_commits` reads only the HEAD and branch reflogs, never stashes or
  remote-tracking refs, lists only commits no ref reaches, and changes nothing; bringing
  one back goes through the ordinary branch-create or cherry-pick actions.
- Keep selected-file stashes and stash identity checks, validated remotes/tag
  operations, worktree restrictions and large-file warnings. Submodule actions must
  validate paths against listed submodules.

### Branches

- `branches_delete` removes only branches from a fresh stale list that are still at the
  commits the user saw.
- Branch cleanup excludes the default branch and branches checked out in any
  worktree. Revalidate every selected name/OID against a fresh stale list while
  holding the repository lock before deletion. Do not infer that a gone upstream
  means a branch has no unique commits; show its unmerged count for review.
- Pins are device-local preferences, not refs or GitHub state. Preserve per-repository
  full-ref keys and the 50-item bounds when reading malformed or stale storage.

### Sync and transfers

- Pull works like GitHub Desktop: fast-forward when possible, otherwise merge, or
  rebase when Git's `pull.rebase` is set; fast-forward-only pull stays available
  from the sync menu. Preserve explicit merge actions. A pull with `changes: "move"`
  stashes after fetching and keeps the stash whenever the changes cannot come back
  cleanly.
- The only force push is `push_force_lease`: confirmed, offered only when diverged,
  leased on the remote-tracking commit the user saw (never plain `--force`, never
  trusting a ref a background fetch may have moved) and with `--force-if-includes`.
- Preserve existing local PR branches on checkout; fetched PR updates remain available
  through remote refs for an explicit merge.
- Tag publishing uses explicit validated tag refspecs; never turn a pending-tag push
  into a broad `--tags` push.
- Only a transfer's network part may be cancelled: never stop Git while it merges,
  rebases or updates references. Keep pull split into a fetch and a local step, and
  call `transfer::settle` before a command that must finish. A cancelled clone may
  delete only a destination that was missing or empty before it started.
- Preserve listener cleanup, running-state guards and path filtering in
  `useTransfer.ts` so unrelated progress cannot attach to another repository. Progress
  percentages describe the current Git phase, not the complete operation. Cancellation
  must stop the transfer's process group/helpers and keep repository mutation locks
  until the operation has settled.
- Background fetches refresh tracking refs, never pull or rewrite working files.
  Preserve per-repository mutation locking and the expected OID on force-push
  requests even when background fetches have moved a remote-tracking ref.
- Workspace fetches must keep processing remaining repositories after a failure.

### GitHub writes and API access

- GitHub writes use the fixed `github_pull`
  create/review/merge/comment/edit/close/reopen/reviewer/draft/update_branch actions,
  plus the separate `github_create_repository` for publishing, `github_issue`
  (create/comment/close/reopen/label/assign) and `github_run` (re-run/cancel/dispatch).
  Merges must send the reviewed head SHA and respect repository permissions and allowed
  merge methods. `update_branch` sends the head SHA the user saw as
  `expected_head_sha`.
- PR draft changes use only the two fixed GraphQL mutations, never arbitrary queries
  from the UI. The only other GraphQL is the fixed conversation query, thread resolving
  and review reactions in `github/comments.rs`, and in `github.rs` the viewed-files
  query, the two viewed-file mutations and the two auto-merge mutations. Enabling
  auto-merge sends the reviewed head SHA as `expectedHeadOid`.
- Inline review comments must use validated diff targets and the reviewed head SHA.
  Pending review comments (`src/reviewDraft.ts`) stay on this device, are sent in one
  review with the head SHA they were written for, and clear on sign-out.
- Applying a suggested change is a local working-file edit, never a GitHub write. It is
  offered only on open pull requests whose head branch or `pr/NUMBER` is checked out.
  `src/suggestions.ts` builds the patch from the pull request's shown lines with
  unchanged context on at least one side, refuses when there is none, and sends it
  through `patch_apply` so `git apply` rejects a working file that no longer matches.
- After a pull request merge, finishing up sends the merged commit as `base` with
  `branch_delete` and `remote_branch_delete`, so a branch that moved on is kept.
- Releases never let GitHub create a tag unless the user chose its branch; only drafts
  can be deleted.
- Workflow YAML is parsed as data, never executed; only dispatch-capable workflows and
  validated branch/input requests may run.
- Keep issue search text literal. Issue lists must exclude pull requests without losing
  page navigation. Keep issue/run/job IDs and actions validated in the backend; re-run
  and cancel remain explicit user actions subject to GitHub's permissions.
- Reviewer/label/assignee choices load lazily and are bounded to five pages of
  100 names. Reset their cache and stale-response guards when changing repositories;
  retain existing choices even when a filtered list does not show them.

### GitHub content

- Render GitHub Markdown as React elements only: never inject HTML or load remote
  images. Links outside GitHub need a confirmation showing the address before
  `open_external`, which accepts only http(s) URLs without credentials.
- Keep Markdown task lists read-only, code blocks syntax-highlighted as text and
  issue/mention links scoped to the selected GitHub host. HTML comments and unsafe
  URL schemes must not become executable or navigable content. Keep Markdown/link
  rules shared through `Comment.tsx`.
- PR conversation loading uses `loadPages` limits and completion/error indicators.
  Do not hide already-loaded comments after a later page fails or mistake an
  incomplete review list for absence of reviews. Latest reviewer decisions and
  requested reviewers must remain distinct.
- Workflow job logs keep only a bounded tail and render as text. Colours come only from
  SGR escape codes, parsed into styled text spans with validated colours; every other
  escape sequence is dropped.
- Use `SuggestField` for fields whose text GitHub reads, and never let it take
  Ctrl/⌘+Enter.

### Polling and notifications

- The Actions tab polls only while a run is unfinished and the tab is open; switching
  tabs stops run polling. Live elapsed times use `useNow`, which ticks only while
  something is running and the window is visible.
- Notification polling (`useAlerts.ts`) stays separate from the Actions tab's job
  polling. It follows its Settings switches, starts by recording existing items
  without announcing them, and stops on sign-out. Preserve the recent-project cap,
  first-check baseline, deduplication of PR/run failures and grouping of bursts.
  In-app notices are used while focused; native notices are used otherwise. Do not
  persist tokens or full notification bodies in seen-state.
- The inbox searches GitHub only on demand (start, opening the bell, returning to a
  stale window, refresh), never on a timer, and keeps only item keys and times in its
  read state.

### Accounts, credentials and external requests

- Preserve the GitHub sign-in gate across repository entry points and shortcuts.
  Signing out must close the active repository view. When GitHub cannot be reached at
  launch, the profile remembered in `src/account.ts` keeps local work available; only a
  missing or expired session locks the app. Never store the token with it.
- Keep OAuth API tokens separate from Git transport credentials. Store tokens in
  the OS vault, never in frontend storage, logs, fixtures or committed files.
  Device OAuth uses a public client ID and no embedded client secret.
- GitHub Enterprise hosts must be validated and used consistently for API/OAuth,
  remotes and credential-vault entries. Changing servers requires signing out.
  Keep refresh-token rotation serialized and secrets in the vault.
- Requests from the command line or links are untrusted: accept only a folder or an
  `openRepo` link to the configured GitHub server, and never clone, fetch or switch
  branches without the user's confirmation. Register `x-github-client` only from its
  Settings switch, and remove only GitKitten's own registration.
- Git identity updates write global `user.name`/`user.email`; repository-specific
  overrides remain effective. Commit-signing settings write global Git configuration;
  GitKitten must not handle private signing keys.
- Custom editors must use an absolute executable with the file as an argument, never
  a shell command. Terminal launching uses fixed platform programs and a validated
  repository path.

### App lifecycle and local data

- Commands that change a repository hold a `quitting::begin` guard, so closing the app
  asks first.
- The macOS menu bar only sends fixed action IDs. Keep `app_menu.rs` and
  `src/appMenu.ts` in step, reuse the toolbar's handlers and guards, and leave each
  ⌘ key to either the menu or `keydown`, never both.
- The command palette runs the menu bar's actions through `availableActions` and
  `runAction`, so describe every new menu action in `src/palette.ts`.
- Repository and clone lists group by GitHub owner, after the repository menu's three
  recent ones. Preserve pinned/workspace ordering, filtering and keyboard selection.
- Keep workspace/layout data separate from account settings and credentials. Persist
  only activity metadata; detailed Git/hook output stays in session memory.

### Presentation and appearance

- Use existing CSS patterns and accessible names for controls. Preserve keyboard
  navigation, resizable panels and clear busy/error states.
- Use semantic theme tokens rather than hard-coded dark-only colours. Appearance
  saves immediately through `SettingsStore`; keep these writes separate from
  unsaved Git-setting edits and preserve rollback on failure. Do not store tokens
  in the local view/layout preferences.
- Import styles through `src/styles/main.scss`; preserve the `_base`, `_app`,
  `_theme`, `_motion` cascade and runtime CSS custom properties. Vite uses Sass and
  Lightning CSS minification. Keep production webview guards separate from the dev
  config.
- Animations use the tokens in `src/styles/_motion.scss`, whose single
  `data-motion='reduced'` rule covers the whole app (set by `useAppearance` from
  Settings, or else the system). Scripted animations go through `play` in
  `src/motion.ts`, which that rule cannot reach, and folding sections through
  `Fold`/`useFold`. `useChanged` plays feedback once, only for a change seen on screen
  and not when another repository opens. Keep selection, commit switching and
  scrolling instant, highlight only commits from `arrivedCommits`, and give idle
  animations an end so a resting window stops repainting. Loading text uses
  `loading-message`, which stays hidden for quick loads.

## Validation

Run checks appropriate to the change:

- **Frontend logic:** `npm run check` and `npm run build`.
- **UI interactions:** also the relevant Playwright tests.
- **Rust:** formatting, Rust tests and Clippy.
- **Documentation only:** check commands and relative links and inspect any images.
- **UI changes:** capture the affected state and check it visually.

CI does not run on pushes or pull requests, so run these checks locally; the manually
triggered build workflow runs the full suite on every desktop target. State what was
validated and any checks that could not run.

Add focused regression coverage for changed behaviour using the existing test
patterns:

- Git tests must use disposable temporary repositories.
- Browser tests must mock desktop IPC and account responses rather than access live
  accounts or mutate someone's repository.
- Sandbox tests exercise the real UI with the in-memory backend. Keep both kinds of
  browser tests.
- Never exercise destructive Git actions against this checkout to test the app.

## Documentation and assets

- Keep the README brief for potential users: what the app does, a concise feature
  showcase, screenshots, installation, getting started and current limitations. Put
  detailed maintainer instructions in `docs/development.md`, practical usage in
  `docs/workflows.md`, and operation rules, limits and build/release setup in the other
  linked guides rather than expanding the README into a manual.
- Store README screenshots in `docs/images/`, use repository-relative links and
  descriptive alt text, and label demo data. Never publish private repository names,
  account information or credentials in screenshots.
- Capture README screenshots in **Dark** mode with the **Default** accent (`#ad98ff`)
  from a fresh browser sandbox with `npm run screenshots`, which checks both, and
  inspect every capture. Keep them directly visible under headings, never in a
  dropdown, and include the current lane headers/reference labels and GitHub tabs. The
  views and viewport sizes live in `docs/screenshots.md`.
- File icons are bundled from the pinned `material-icon-theme` dependency by the
  Vite plugin in `scripts/file-icons.mjs`; do not copy icons or hand-maintain maps.
- `public/brand/gitkitten-logo.png` is the active artwork source. After intentional
  branding changes, run `npm run brand` to regenerate wordmarks and native icons;
  the script preserves the source and also regenerates installer artwork. Use
  `npm run brand:installer` for only the checked-in NSIS BMPs. See `docs/branding.md`.
- Do not hand-edit generated build outputs or commit `node_modules/`, `dist/`,
  `src-tauri/target/`, `test-results/` or signing keys.

## Releases

Native packages must be built on their target OS. Stable `vMAJOR.MINOR.PATCH` tags
trigger the release workflow, which synchronizes package versions, signs updater
artifacts and publishes only after Windows x64, Apple Silicon macOS and Linux x64
update targets are verified. The same version tag with a trailing `L` (`v1.2.3L`) is
released from local machines by `scripts/release-local.mjs`, and the workflow ignores
it. Ordinary commits do not publish releases. Follow `docs/releases.md` for signing and
`docs/github.md` for OAuth configuration; keep private keys and tokens out of source
control.

Use `scripts/tauri.mjs` through the npm scripts so native and frontend versions
resolve consistently from the highest stable tag reachable from HEAD, falling back
to `package.json`. Local test builds have a separate identity/settings/vault entry
and no updater; preserve that isolation. Publisher signing/notarization is optional
and separate from updater signing; validate release-signing changes with the script
tests and never commit certificates, tokens or private keys.
