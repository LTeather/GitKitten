# Repository guidance

## Project

GitKitten is a local-first desktop Git client for Windows, macOS and Linux. The
frontend uses React 19, TypeScript and Vite; the native backend uses Rust and Tauri 2.
Use `README.md` for the public overview, `docs/workflows.md` for user workflows,
and `docs/development.md` as the contributor entry point. Focused guides cover
architecture (`docs/architecture.md`), OAuth (`docs/github.md`) and packaging
and releases (`docs/releases.md`). The product
blends GitHub Desktop's focused change workflow with GitKraken's visual graph and
branch exploration; preserve that direction and GitKitten's own branding.

## Setup and commands

- Prerequisites: Node.js 24+, stable Rust (1.94+), Git 2.35+, and the platform's
  Tauri prerequisites.
- Install dependencies: `npm ci`.
- Desktop development: `npm run desktop`.
- Native packaging on the target OS: `npm run build:windows`, `npm run build:mac`,
  `npm run build:mac:arm64`, `npm run build:linux`. Automated packages target Windows
  x64, Apple Silicon macOS and Linux x64; Intel Mac support is paused.
  `npm run build` builds only the frontend. Desktop development applies
  `src-tauri/tauri.dev.conf.json`; release builds keep DevTools disabled.
- Side-by-side local test installers: `npm run build:local:windows`,
  `npm run build:local:mac`, `npm run build:local:linux`. They apply
  `src-tauri/tauri.local.conf.json` (separate identifier, no updater).
- Browser preview: `npm run dev`, at `http://127.0.0.1:1420`. Outside Tauri the app
  runs against the in-memory sandbox in `src/sandbox/`, which simulates Git and GitHub
  with sample data. Never give browser mode real Git, filesystem or network access.
- Frontend checks: `npm run check` (TypeScript and Vitest).
- Production frontend build: `npm run build`.
- Formatting: `npm run format:check`; use `npm run format` for intentional fixes.
- Browser tests: `npx playwright install chromium`, then `npm run test:ui`.
- Rust formatting: `cargo fmt --manifest-path src-tauri/Cargo.toml --check`.
- Rust tests: `cargo test --manifest-path src-tauri/Cargo.toml --locked`.
- Rust linting: `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`.
- Release and version script tests: `node --test scripts/*.test.mjs`.
- Performance benchmark: `node scripts/benchmark.mjs` (optional `--baseline`);
  generates a disposable temporary repository without network access. See
  `docs/performance.md` for workloads and interpretation.

## Code map

| Location                                                                                               | Responsibility                                                               |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `src/components/`                                                                                      | UI panels, dialogs, graph and diff rendering                                 |
| `src/hooks/useRepository.ts`                                                                           | Repository navigation, refreshes and mutation state                          |
| `src/hooks/useGitHubAuth.ts`                                                                           | Frontend account lifecycle                                                   |
| `src/hooks/useCommitSelection.ts`, `src/fileSelection.ts`                                              | File/hunk/line commit selection and range selection                          |
| `src/hooks/useRemoteStatus.ts`, `src/hooks/useAuthorAvatars.ts`                                        | Background fetch status and author avatars                                   |
| `src/api.ts`, `src/types.ts`                                                                           | Typed desktop bridge and frontend models                                     |
| `src/graph.ts`, `src/diff.ts`                                                                          | Pure algorithms with adjacent Vitest tests                                   |
| `src/historyIndex.ts`                                                                                  | Cached graph refs, search matches and viewport preparation                   |
| `src/mergeDiff.ts`, `src/mergeNavigation.ts`, `src/wordDiff.ts`                                        | Bounded three-way comparisons, line correspondence and word highlights       |
| `src/components/CodeEditor.tsx`, `src/components/MergeSource.tsx`                                      | Text-only syntax layers, line numbers and synchronized merge panes           |
| `src/branchPolicy.ts`, `src/hooks/useBranchPolicy.ts`                                                  | GitHub branch-protection checks and warning state                            |
| `src/hooks/useBranchPull.ts`, `src/components/PullRequestBadge.tsx`                                    | The current branch's pull request, its checks and re-running them            |
| `src/activity.ts`, `src/components/WorkspaceDialog.tsx`                                                | Local operation metadata and named repository groups                         |
| `src/components/ChoicePicker.tsx`                                                                      | Shared themed choice menus, keyboard navigation and dismissal                |
| `src/appearance.ts`, `src/styles/_theme.scss`                                                          | Theme, accent tokens and semantic colours                                    |
| `src/styles/main.scss`, `src/styles/_base.scss`, `src/styles/_app.scss`                                | Single Sass entry point and ordered application styles                       |
| `src/styles/_motion.scss`, `src/hooks/useBrief.ts`                                                     | Motion tokens, animations, reduced motion and momentary feedback             |
| `src/motion.ts`, `src/hooks/useFold.ts`, `src/components/Fold.tsx`                                     | Scripted animations and sections that unfold                                 |
| `src/hooks/useSlide.ts`, `src/hooks/useChanged.ts`                                                     | Rows sliding to new places, and feedback when a value changes                |
| `src/hooks/useDeparture.ts`, `src/hooks/useNewKeys.ts`, `src/hooks/useGraphMotion.ts`, `src/copied.ts` | Rows leaving and arriving, history rows and labels moving, and the copy chip |
| `src/settingsStore.ts`, `src/session.ts`                                                               | Serialized settings writes and per-repository view restoration               |
| `src/syntax.ts`, `scripts/file-icons.mjs`                                                              | Safe syntax tokens and bundled Material file icons                           |
| `src/menus.ts`, `src/sync.ts`, `src/github.ts`                                                         | Context-menu rules, sync action and PR policies                              |
| `src/workflows.ts`, `src/branches.ts`, `src/dragging.ts`                                               | Rewrite/publish rules, branch ordering and drag actions                      |
| `src/shortcuts.ts`, `src/editors.ts`, `src/coauthors.ts`                                               | Keyboard bindings, editor choices and co-author trailers                     |
| `src/productionWebview.ts`, `src/app-version.d.ts`                                                     | Production browser guards and injected frontend version                      |
| `src/sandbox/`                                                                                         | Simulated Git/GitHub backend for the browser preview                         |
| `src/demo.ts`                                                                                          | Static sample snapshot used by test fixtures                                 |
| `src-tauri/src/git.rs`                                                                                 | Git execution, parsing and serialized mutations                              |
| `src-tauri/src/github.rs`                                                                              | GitHub device OAuth, API access and OS-vault storage                         |
| `src-tauri/src/credentials.rs`                                                                         | Authenticated loopback ASKPASS bridge                                        |
| `src-tauri/src/selected_commit.rs`                                                                     | Temporary-index commits and preservation of unchecked staging                |
| `src-tauri/src/history_tools.rs`                                                                       | Operation undo, bisect, patches and Trash-backed discards                    |
| `src-tauri/src/conflicts.rs`                                                                           | Conflict reads, stale-content guards and resolution writes                   |
| `src-tauri/src/image_preview.rs`, `src-tauri/src/file_actions.rs`                                      | Bounded image previews and validated file actions                            |
| `src-tauri/src/paths.rs`, `src/paths.ts`                                                               | Reversible non-UTF-8 file names and their display                            |
| `src/issues.ts`, `src/components/IssuesPanel.tsx`, `src/components/ActionsPanel.tsx`                   | GitHub issues, workflow runs and job logs                                    |
| `src/images.ts`, `src/components/ImageComparison.tsx`                                                  | Image diffs with dimensions and size difference                              |
| `src-tauri/src/repository_watch.rs`                                                                    | Debounced repository and linked-worktree watching                            |
| `src-tauri/src/lib.rs`                                                                                 | Tauri commands, settings and service wiring                                  |
| `tests/ui/`                                                                                            | Playwright interaction tests and mocked desktop IPC                          |
| `scripts/`, `.github/workflows/`                                                                       | Branding, versioning, updater setup and CI/releases                          |
| `scripts/app-version.mjs`, `scripts/tauri.mjs`                                                         | Shared tag-derived app version and native CLI wrapper                        |
| `scripts/configure-release-signing.mjs`, `scripts/sign-windows.ps1`                                    | Optional publisher signing, separate from updater signatures                 |
| `scripts/release-local.mjs`                                                                            | Releases built and uploaded from local machines, without Actions             |
| `src/commitDraft.ts`                                                                                   | Per-repository commit messages, kept across restarts                         |
| `src/palette.ts`, `src/components/CommandPalette.tsx`                                                  | Command palette search over menu actions, branches and repositories          |
| `src/diffFind.ts`, `src/codeDisplay.ts`                                                                | Find in diff, change stepping, diff text size and wrapping                   |
| `src/visits.ts`, `src/hooks/useVisits.ts`                                                              | Back and forward through viewed commits and files                            |
| `src/pins.ts`, `src/pinRows.ts`                                                                        | Pinned repositories and branches on this device, and moving them             |
| `src-tauri/src/branch_cleanup.rs`, `src/components/CleanupDialog.tsx`                                  | Finding and deleting merged or abandoned local branches                      |
| `src/branchDeletion.ts`, `src/components/DeleteBranchDialog.tsx`                                       | Deleting one branch, its remote copy and the lost-commit warning             |
| `src/components/FolderDrop.tsx`                                                                        | Opening a folder dropped on the window                                       |
| `src/markdown.ts`, `src/components/Markdown.tsx`                                                       | GitHub Markdown as React elements, and its link rules                        |
| `src/alerts.ts`, `src/hooks/useAlerts.ts`                                                              | Review, check and workflow-run notifications                                 |
| `src/mutes.ts`                                                                                         | Workflows whose notifications are muted, stored on this device               |
| `src/components/ToggleList.tsx`, `src/hooks/useRepositoryNames.ts`                                     | Reviewer, label and assignee editing                                         |
| `src/workflowInputs.ts`, `src/components/RunWorkflow.tsx`                                              | Starting workflows with `workflow_dispatch` inputs                           |
| `src-tauri/src/open_requests.rs`, `src/openRequests.ts`                                                | Folders and links opened from outside, single running copy                   |
| `src/components/GitIdentity.tsx`                                                                       | Global Git name and email                                                    |
| `src/components/Pagination.tsx`                                                                        | Shared paginated GitHub lists                                                |
| `src-tauri/src/transfer.rs`, `src/hooks/useTransfer.ts`                                                | Progress and cancelling for clone, fetch, pull and push                      |
| `src/paging.ts`, `src/components/Comment.tsx`                                                          | Bounded loading of comments and their shared display                         |
| `src/avatars.ts`, `src/hooks/useAuthorAvatars.ts`                                                      | Sequential visible-author lookups and cached avatar state                    |
| `src/suggest.ts`, `src/components/SuggestField.tsx`                                                    | Issue and people suggestions in message fields                               |
| `src-tauri/src/quitting.rs`, `src/components/QuitDialog.tsx`                                           | Asking before closing while Git works                                        |
| `src-tauri/src/background.rs`                                                                          | Hiding the page and freeing memory while minimised on Windows                |
| `src-tauri/src/starter.rs`, `src/components/NewRepositoryDialog.tsx`                                   | New repositories with README, .gitignore and licence                         |
| `src/components/ItemCard.tsx`, `src/components/LabelChips.tsx`                                         | Shared cards and label colours of the GitHub lists                           |
| `src/comments.ts`, `src/hooks/useTalk.ts`, `src-tauri/src/github/comments.rs`                          | Comment changes, reactions and review threads                                |
| `src/releases.ts`, `src/components/ReleasesPanel.tsx`, `src-tauri/src/github/releases.rs`              | GitHub releases and their tags                                               |
| `src/reviewDraft.ts`                                                                                   | Line comments waiting to be sent with a review                               |
| `src/components/CrashScreen.tsx`                                                                       | What shows when the interface fails                                          |
| `src/appMenu.ts`, `src-tauri/src/app_menu.rs`                                                          | Fixed macOS menu actions shared with the command palette                     |
| `src-tauri/src/recovery.rs`, `src/components/RecoverDialog.tsx`                                        | Commits only the reflog still reaches, and bringing them back                |
| `src/fileTree.ts`                                                                                      | Changed files grouped into folders, and the remembered layout                |
| `src/inbox.ts`, `src/components/InboxButton.tsx`                                                       | Items needing the user's attention, and what has been read on this device    |
| `src/hiddenRefs.ts`                                                                                    | Branches hidden from the graph on this device                                |
| `src/conventions.ts`                                                                                   | Conventional Commits types, scope suggestions and the sign-off choice        |
| `src-tauri/src/templates.rs`, `src/hooks/useTemplates.ts`, `src/components/TemplatePicker.tsx`         | Pull request, issue and commit message templates read at HEAD                |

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
- Keep graph and diff rendering virtualized. Cache reference/search indexes
  between scrolls, retain original hunk/line identities and reuse unchanged commit
  arrays on refresh. Preserve comparison/highlighting fallbacks for large files;
  check `docs/performance.md` when changing these paths. The graph and the changed-file
  rows are memoized: pass them handlers through `useStableCallback`, and list every value
  they show as a dependency.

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

### GitHub content, permissions and external requests

- GitHub writes use
  the fixed `github_pull` create/review/merge/comment/edit/close/reopen/reviewer/draft/update_branch
  actions, plus the separate
  `github_create_repository` for publishing, `github_issue`
  (create/comment/close/reopen/label/assign) and `github_run` (re-run/cancel/dispatch); merges must send the reviewed
  head SHA and respect repository permissions and allowed merge methods.
- Render GitHub Markdown as React elements only: never inject HTML or load remote
  images. Links outside GitHub need a confirmation showing the address before
  `open_external`, which accepts only http(s) URLs without credentials.
- Keep Markdown task lists read-only, code blocks syntax-highlighted as text and
  issue/mention links scoped to the selected GitHub host. HTML comments and unsafe
  URL schemes must not become executable or navigable content. PR draft changes
  use only the two fixed GraphQL mutations, never arbitrary queries from the UI. The only
  other GraphQL is the fixed conversation query, thread resolving and review reactions in `github/comments.rs`,
  and in `github.rs` the viewed-files query, the two viewed-file mutations and the two
  auto-merge mutations. Enabling auto-merge sends the reviewed head SHA as `expectedHeadOid`.
- Pending review comments (`src/reviewDraft.ts`) stay on this device, are sent in one review
  with the head SHA they were written for, and clear on sign-out. Releases never let GitHub
  create a tag unless the user chose its branch; only drafts can be deleted.
- Requests from the command line or links are untrusted: accept only a folder or an
  `openRepo` link to the configured GitHub server, and never clone, fetch or switch
  branches without the user's confirmation. Register `x-github-client` only from its
  Settings switch, and remove only GitKitten's own registration.
- Notification polling follows its Settings switches, starts by recording existing
  items without announcing them, and stops on sign-out. Keep issue search text literal.
- Keep notification polling separate from the Actions tab's job polling. Preserve
  the recent-project cap, first-check baseline, deduplication of PR/run failures
  and grouping of bursts. In-app notices are used while focused; native notices
  are used otherwise. Do not persist tokens or full notification bodies in seen-state.
- Reviewer/label/assignee choices load lazily and are bounded to five pages of
  100 names. Reset their cache and stale-response guards when changing repositories;
  retain existing choices even when a filtered list does not show them.
- Workflow job logs keep only a bounded tail and render as text. The Actions
  tab polls only while a run is unfinished and the tab is open; notifications poll
  separately in `useAlerts.ts`.
- File names may not be UTF-8. In Rust convert them with `paths.rs` (`from_bytes`,
  `os`, `join`), never lossily; show them in the UI through `displayPath`.
- Keep encoded path identity for requests, selections and comparisons; escaped
  display text must never be sent back as the actual path. Preserve the UTF-8
  repository-root requirement and explicit unsupported-path errors on Windows.
- Issue lists must exclude pull requests without losing page navigation. Keep
  issue/run/job IDs and actions validated in the backend. Job logs are plain text,
  limited to the bounded tail; re-run/cancel must remain explicit user actions
  subject to GitHub's permissions. Switching tabs must stop run polling.
- Commit drafts are kept per repository in local storage (never in the sandbox) and
  clear when the user signs out, not when a session expires. Messages being amended are
  not stored. Restoring an
  undone message must not replace an existing draft; adding an issue-closing
  trailer must preserve text and avoid duplicate trailers. See `src/commitDraft.ts`.

### Merging, rewriting history and transfers

- Both conflict editor views must share stale-content and unresolved-marker guards.
  Three-way sources come from bounded index-stage reads. Sync scrolling must map
  through inserted/deleted lines; line/word highlights are bounded, text-only
  overlays and must not change the edited text or selection.
- Merge previews compare committed tips without changing refs, staging, working
  files or operation state. Keep the Git 2.38+ check and refresh previews when
  either tip changes. Branch-protection information is advisory and may be absent
  offline or without permissions; retain GitHub's authoritative write checks.
- Pull works like GitHub Desktop: fast-forward when possible, otherwise merge, or
  rebase when Git's `pull.rebase` is set; fast-forward-only pull stays available
  from the sync menu. Preserve explicit merge actions. The only force push is
  `push_force_lease`: confirmed, offered only when diverged, leased on the
  remote-tracking commit the user saw (never plain `--force`, never trusting a
  ref a background fetch may have moved) and with `--force-if-includes`.
  Reword/rewrite of pushed history requires the explicit shared-history warning
  and confirmation; never set `force` silently. Rebase preserves merges. Plans
  spanning merges keep first-parent order and retain merge commits; all todo
  entries use validated commit IDs. Preserve existing local PR branches on checkout;
  fetched PR updates remain available through remote refs for an explicit merge.
- Only a transfer's network part may be cancelled: never stop Git while it merges,
  rebases or updates references. Keep pull split into a fetch and a local step, and
  call `transfer::settle` before a command that must finish. A cancelled clone may
  delete only a destination that was missing or empty before it started.
- Preserve listener cleanup, running-state guards and path filtering in
  `useTransfer.ts` so unrelated progress cannot attach to another repository. Progress percentages
  describe the current Git phase, not the complete operation. Cancellation must
  stop the transfer's process group/helpers and keep repository mutation locks
  until the operation has settled.

### Conversations, recovery and local preferences

- PR conversation loading uses `loadPages` limits and completion/error indicators.
  Do not hide already-loaded comments after a later page fails or mistake an
  incomplete review list for absence of reviews. Latest reviewer decisions and
  requested reviewers must remain distinct. Keep Markdown/link rules shared through
  `Comment.tsx`.
- Git identity updates write global `user.name`/`user.email`; repository-specific
  overrides remain effective. Workflow YAML is parsed as data, never executed;
  only dispatch-capable workflows and validated branch/input requests may run.
- Amend, undo, reset and reword must retain the backend's remote-reachability and
  expected-HEAD guards. The operation undo journal (`history_tools.rs`) must keep
  checking that its entry still applies, use `reset --keep`/`--soft` only, and refuse
  to drop pushed commits. Whole-file discards go to the system Trash first; tests
  must set `trash_dir` (see `test_service`) rather than use the real Trash. Patches
  are applied atomically with `git apply` from stdin, never with `--unsafe-paths`. Keep selected-file stashes and stash identity checks,
  validated remotes/tag operations, worktree restrictions and large-file warnings.
- Graph avatars are looked up only for published commits on screen, through the
  bounded, one-at-a-time `AvatarLookup` in `src/avatars.ts`.
- The command palette runs the menu bar's actions through `availableActions` and
  `runAction`, so describe every new menu action in `src/palette.ts`.
- `branches_delete` removes only branches from a fresh stale list that are still at the
  commits the user saw. `commit_fixup` rewrites unpushed commits without touching
  working files, and refuses entirely when the changes do not fit one of them.
  A pull with `changes: "move"` stashes after fetching and keeps the stash whenever the
  changes cannot come back cleanly.
- `lost_commits` reads only the HEAD and branch reflogs, never stashes or remote-tracking
  refs, lists only commits no ref reaches, and changes nothing; bringing one back goes
  through the ordinary branch-create or cherry-pick actions.
- `file_restore` writes only the working file and moves the version it replaces to the
  Trash first. After a pull request merge, finishing up sends the merged commit as `base`
  with `branch_delete` and `remote_branch_delete`, so a branch that moved on is kept.
- Find in diff searches the parsed lines, never the rendered rows. Wrapped diffs are not
  virtualized, so keep `WRAP_LIMIT`.
- Back and forward (`src/visits.ts`) restore a place's history view, commit and file
  together, and skip places that no longer exist. They never change refs or files.
- Keep find literal and case-insensitive with `FIND_LIMIT`; changing text size,
  wrapping or find state must not change original hunk/line selection identities.
  Display preferences are saved through the settings queue, independently of
  unsaved Git-setting drafts.
- Branch cleanup excludes the default branch and branches checked out in any
  worktree. Revalidate every selected name/OID against a fresh stale list while
  holding the repository lock before deletion. Do not infer that a gone upstream
  means a branch has no unique commits; show its unmerged count for review.
- Pins are device-local preferences, not refs or GitHub state. Preserve per-repository
  full-ref keys and the 50-item bounds when reading malformed or stale storage.
- Hidden branches are device-local too and only add validated `--exclude` options before
  `--branches`, `--remotes` and `--tags`; HEAD always stays in the history. `update_branch`
  sends the head SHA the user saw as `expected_head_sha`. The inbox searches GitHub only
  on demand (start, opening the bell, returning to a stale window, refresh), never on a
  timer, and keeps only item keys and times in its read state. Templates are read from
  HEAD with size and count limits and used as text.

### App lifecycle, background work and credentials

- Commands that change a repository hold a `quitting::begin` guard, so closing the app asks first.
- `skipHooks` applies to one commit and is never stored. Starter files never replace
  existing ones. Use `SuggestField` for fields whose text GitHub reads, and never let it
  take Ctrl/⌘+Enter.
- Repository and clone lists group by GitHub owner, after the repository menu's three
  recent ones. Preserve pinned/workspace
  ordering, filtering and keyboard selection. Change totals cover all working-tree
  files, independently of filtering and commit selection. Keep the last-commit and
  amend subject above timing/actions in the compact composer.
- The macOS menu bar only sends fixed action IDs. Keep `app_menu.rs` and
  `src/appMenu.ts` in step, reuse the toolbar's handlers and guards, and leave each
  ⌘ key to either the menu or `keydown`, never both.
- Background fetches refresh tracking refs, never pull or rewrite working files.
  Preserve per-repository mutation locking and the expected OID on force-push
  requests even when background fetches have moved a remote-tracking ref.
- Workspace fetches must keep processing remaining repositories after a failure.
  Keep workspace/layout data separate from account settings and credentials.
  Persist only activity metadata; detailed Git/hook output stays in session memory.
  Terminal launching uses fixed platform programs and a validated repository path.
- Keep full-history search queries literal and bounded. Tag publishing uses
  explicit validated tag refspecs; never turn a pending-tag push into a broad
  `--tags` push. Submodule actions must validate paths against listed submodules.
- Preserve the GitHub sign-in gate across repository entry points and shortcuts.
  Signing out must close the active repository view. When GitHub cannot be reached at
  launch, the profile remembered in `src/account.ts` keeps local work available; only a
  missing or expired session locks the app. Never store the token with it.
- Keep OAuth API tokens separate from Git transport credentials. Store tokens in
  the OS vault, never in frontend storage, logs, fixtures or committed files.
  Device OAuth uses a public client ID and no embedded client secret.
- GitHub Enterprise hosts must be validated and used consistently for API/OAuth,
  remotes and credential-vault entries. Changing servers requires signing out.
  Keep refresh-token rotation serialized and secrets in the vault. Inline review
  comments must use validated diff targets and the reviewed head SHA.
- Retain preview limits, binary-file handling and the sandbox boundary: the
  sandbox loads only outside Tauri and keeps every change in memory. When a Git or
  GitHub command changes, update its sandbox simulation to match.

### Presentation, performance and appearance

- Use existing CSS patterns and accessible names for controls. Preserve keyboard
  navigation, resizable panels and clear busy/error states.
- Use semantic theme tokens rather than hard-coded dark-only colours. Appearance
  saves immediately through `SettingsStore`; keep these writes separate from
  unsaved Git-setting edits and preserve rollback on failure. Do not store tokens
  in the local view/layout preferences.
- Syntax previews render token trees as text, never executable HTML. Keep image
  size and repository-path checks, and validate external file actions in Rust.
- Import styles through `src/styles/main.scss`; preserve the `_base`, `_app`,
  `_theme`, `_motion` cascade and runtime CSS custom properties. Vite uses Sass and Lightning
  CSS minification. Keep production webview guards separate from the dev config.
- Animations use the tokens in `src/styles/_motion.scss`, whose single
  `data-motion='reduced'` rule covers the whole app (set by `useAppearance` from
  Settings, or else the system). Scripted animations go through `play` in `src/motion.ts`,
  which that rule cannot reach, and folding sections through `Fold`/`useFold`. `useChanged` plays feedback once, only for a
  change seen on screen and not when another repository opens. Keep selection, commit switching
  and scrolling instant, highlight only commits from `arrivedCommits`, and give idle
  animations an end so a resting window stops repainting. Loading text uses
  `loading-message`, which stays hidden for quick loads.
- Commit-signing settings write global Git configuration; GitKitten must not
  handle private signing keys. Custom editors must use an absolute executable
  with the file as an argument, never a shell command.

## Validation

Run checks appropriate to the change. Frontend logic changes should pass
`npm run check` and `npm run build`; UI interaction changes should also pass the
relevant Playwright tests. Rust changes should pass formatting, Rust tests and
Clippy. CI does not run on pushes or pull requests, so run these checks locally;
the manually triggered build workflow runs the full suite on every desktop target.

Add focused regression coverage for changed behavior using the existing test
patterns. Git tests must use disposable temporary repositories. Browser tests must
mock desktop IPC and account responses rather than access live accounts or mutate
someone's repository. Sandbox tests exercise the real UI with the in-memory
backend; keep both types of browser tests. Never exercise destructive Git actions against this checkout
to test the app.

For documentation-only changes, check commands and relative links and inspect any
images. For UI changes, capture the affected state and check it visually. State
what was validated and any checks that could not run.

## Documentation and assets

- Keep the README focused on public visitors: what the app does, screenshots,
  installation, getting started and current limitations. Put detailed maintainer
  instructions in `docs/development.md` and practical usage in `docs/workflows.md`.
- Store README screenshots in `docs/images/`, use repository-relative links and
  descriptive alt text, and label demo data. Never publish private repository
  names, account information or credentials in screenshots.
- Capture README screenshots in **Dark** mode with the **Default** accent
  (`#ad98ff`). Use a fresh browser sandbox, verify the appearance in Settings, and
  visually inspect captures. See `docs/screenshots.md` for the capture procedure.
- File icons are bundled from the pinned `material-icon-theme` dependency by the
  Vite plugin in `scripts/file-icons.mjs`; do not copy icons or hand-maintain maps.
- `public/brand/gitkitten-logo.png` is the active artwork source. After intentional
  branding changes, run `npm run brand` to regenerate wordmarks and native icons;
  the script preserves the source and also regenerates installer artwork. Use
  `npm run brand:installer` for only the checked-in NSIS BMPs. See `docs/branding.md`.
- Do not hand-edit generated build outputs or commit `node_modules/`, `dist/`,
  `src-tauri/target/`, `test-results/` or signing keys.
- Keep the README brief for potential users: a concise feature showcase, screenshots
  and getting started. Put detailed operation rules, limits and build/release setup
  in the linked guides rather than expanding the README into a manual.
- Keep README screenshots directly visible under headings; do not wrap them in a
  dropdown. Include the current lane headers/reference labels and GitHub tabs when
  refreshing the gallery. Capture procedure and viewport sizes live in
  `docs/screenshots.md`.

## Releases

Native packages must be built on their target OS. The same version tag with a
trailing `L` (`v1.2.3L`) is released from local machines by `scripts/release-local.mjs`,
and the workflow ignores it. Stable `vMAJOR.MINOR.PATCH` tags trigger the release workflow, which synchronizes package versions, signs updater
artifacts and publishes only after Windows x64, Apple Silicon macOS and Linux x64
update targets are verified. Ordinary commits do not publish releases. Follow
`docs/releases.md` for signing and `docs/github.md` for OAuth configuration;
keep private keys and tokens out of source control.

Use `scripts/tauri.mjs` through the npm scripts so native and frontend versions
resolve consistently from the highest stable tag reachable from HEAD, falling back
to `package.json`. Local test builds have a separate identity/settings/vault entry
and no updater; preserve that isolation. Publisher signing/notarization is optional
and separate from updater signing; validate release-signing changes with the script
tests and never commit certificates, tokens or private keys.
