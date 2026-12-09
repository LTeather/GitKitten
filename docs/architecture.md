# Architecture and implementation

[Developer guide](development.md) · [Repository rules](../AGENTS.md) · [Performance](performance.md) · [GitHub integration](github.md)

React renders the interface and calls typed commands through `src/api.ts`.
Tauri routes those commands to Rust services that invoke installed Git directly.
Outside Tauri, the bridge uses an in-memory sandbox instead. Keep command contracts,
serialized fields and sandbox behavior in step.

## Repository operations

Repository mutations share a lock keyed by the common Git directory, including
linked worktrees. Reads disable optional Git locks, and filesystem watching is
debounced. Frontend request generations reject stale repository, commit and diff
responses.

Commit checkboxes select working-tree content independently of Git's index.
`selected_commit.rs` validates fresh content, builds a temporary index, commits it
and reconciles selected paths while retaining unchecked staging and working files.
A successful commit followed by a reconciliation error must never be retried
automatically. Partial discards change only the working file; whole-file discards
go to the system Trash first.

Conflict editors reject stale saves and unresolved markers. History rewrites,
undo, force push and branch deletion revalidate the commits the user reviewed.
Preserve the detailed invariants in [AGENTS.md](../AGENTS.md#implementation-conventions).

## Current interface structure

`ChangesPanel.tsx` owns working-file selection, aggregate additions/deletions,
the compact commit composer and the subject-first last-commit/amend panel. Totals
describe all changed files, even when the list is filtered or some are unticked.
The repository picker and clone dialog group repositories by GitHub owner while
preserving pins, workspaces, filtering and keyboard navigation.

`ItemCard`, `LabelChips`, `UserAvatar` and `Comment` provide shared GitHub panel
presentation. `SuggestField` offers issue and people suggestions without consuming
the form's Ctrl/⌘+Enter shortcut. Commit drafts persist per repository on this device;
explicit sign-out clears them, while an expired session does not.

## Stylesheets

`src/styles/main.scss` is the single stylesheet entry point imported by
`src/main.tsx`. It loads underscore-prefixed Sass partials with `@use`, in cascade
order: `_base.scss` for global defaults, `_app.scss` for application styles, then
`_theme.scss` for palettes and appearance overrides, then `_motion.scss` for motion
tokens, transitions and animations. Keep runtime theme and accent
values as CSS custom properties so appearance changes apply without recompiling.

Vite compiles SCSS using the pinned `sass` development dependency. Production
builds explicitly minify the generated CSS with Lightning CSS through
`build.cssMinify` in `vite.config.ts`.

## Navigation and display behavior

The command palette (`Ctrl+K` / `⌘K`) searches available actions, branches and
repositories. It shares the `appMenu.ts` handler registry with the macOS menu bar,
so enabling conditions and mutation guards must stay identical. The open diff
handles Find before history does; keyboard help derives from `shortcuts.ts`.

`diffFind.ts` searches parsed source/diff lines literally, case-insensitively, and
stops at 5,000 matches. It must not search only virtualized DOM rows. Text sizes
are 10, 11 (default), 13 and 15 pixels. Wrapping is limited to 2,000 lines because
wrapped rows cannot use fixed-height virtualization; larger diffs keep sideways
scrolling. Display changes retain original hunk and line selection identities.

Pins in `pins.ts` are local preferences, bounded to 50 repositories and 50 refs
per repository. Branch cleanup is handled in `branch_cleanup.rs`: list local
branches merged into the default branch or with gone upstreams, exclude the default
and checked-out branches, show unique-commit counts, then revalidate the selected
names/OIDs against a fresh list before deleting. It is not a blanket remote prune.

Motion follows the system until overridden in Settings. `useAppearance` sets the
single root `data-motion` attribute; `_motion.scss` provides the global reduced
mode. Scripted animations, such as folding sections, use `play` in `src/motion.ts`, which
checks the same attribute. Diff display and motion settings save through the existing serialized queue.

Graph avatars use one request at a time, up to 60 requests per repository/session,
with 100 commits per request. Unresolved authors are tried through up to three
published commits; failures wait a minute before retrying. Noreply emails carrying
a GitHub account ID can provide the avatar URL directly. If commit-based lookup fails, a public-profile lookup may supply an avatar only
when its email matches exactly; results are cached for the session. Missing or offline
authors keep initials, and Enterprise images continue through the desktop data-URL path.

## Transfers, opening requests and Git settings

`transfer.rs` tracks one remote operation's lifecycle and emits phase, optional
percentage and Git-reported size/speed. `useTransfer.ts` associates events with the
operation and path. Percentages restart for each phase. Pull fetches first, then
settles the transfer before the local merge/rebase. Once settled, cancellation
must no longer stop the process or interrupt reference/index changes.

Cancellation stops the remote process and helpers; it does not undo completed
remote work. Clone cleanup is restricted to a destination absent or empty at the
start. Recursive submodule downloads are part of cloning, but a failed submodule
initialization leaves the successful main clone available and reports the failure.

External folders and `openRepo` links go through `open_requests.rs` and the
single-instance handler. The frontend waits for sign-in and explicit confirmation
before cloning or switching branches. Scheme registration for GitHub Desktop links
is opt-in; tests must not register handlers on the user's system.

Git identity settings change global `user.name`/`user.email` through fixed backend
commands. Repository-local overrides still apply. Workflow dispatch inputs come
from YAML parsed as data with `yaml`, not a shell or workflow interpreter. The
dispatch endpoint receives only validated workflow/ref/input values.

For changes to these paths, use the existing `tests/ui/transfers.spec.ts`,
`tests/ui/opening.spec.ts` and `tests/ui/pull-requests.spec.ts` scenarios plus the
relevant Rust tests. Cancellation and handler-registration tests must stay isolated
from live credentials, real remotes and installed protocol associations.

## Code layout

- `src/components/`: focused UI panels, dialogs and diff/graph renderers.
- `src/hooks/useRepository.ts`: repository navigation, refreshing and mutation state.
- `src/hooks/useCommitSelection.ts`, `src/fileSelection.ts`: file/hunk inclusion and
  line/range selection. `src/menus.ts` and `src/sync.ts`: menu and sync actions.
- `src/hooks/useRemoteStatus.ts`, `src/hooks/useAuthorAvatars.ts`: background fetches,
  recent-project status and graph avatars.
- `src/workflows.ts`, `src/branches.ts`, `src/dragging.ts`: publish/rewrite rules,
  reference ordering and commit/branch drag operations.
- `src/shortcuts.ts`, `src/editors.ts`, `src/coauthors.ts`: shared keyboard bindings,
  validated editor choices and commit trailers.
- `src/appearance.ts`, `src/styles/_theme.scss`: appearance and semantic colours.
- `src/settingsStore.ts`: queued settings patches; `src/session.ts`: local view
  restoration. Never place credentials in those browser preferences.
- `src/syntax.ts`: tokenized source highlighting; `src/components/ImageComparison.tsx`:
  before/after image rendering.
- `src/sandbox/`: isolated in-memory Git/GitHub backend and seed data.
- `src/api.ts` and `src/types.ts`: typed desktop bridge and shared frontend models.
- `src/appMenu.ts`, `src-tauri/src/app_menu.rs`, `src/palette.ts`: fixed action IDs,
  enabled handlers and cross-platform palette search.
- `src/avatars.ts`: bounded sequential author lookups for visible published commits.
- `src/pins.ts`, `src/components/CleanupDialog.tsx`, `src-tauri/src/branch_cleanup.rs`:
  local pins and guarded branch cleanup.
- `src/diffFind.ts`, `src/codeDisplay.ts`: full parsed-line search, change navigation,
  text-size and wrapping limits.
- `src/issues.ts`, `src/components/IssuesPanel.tsx`,
  `src/components/ActionsPanel.tsx`: issues, run/job state and bounded log rendering.
  `src/components/Pagination.tsx` supplies list navigation. Reads and writes remain
  scoped to the selected remote; fixed backend actions validate IDs and payloads.
- `src/markdown.ts`, `src/components/Markdown.tsx`: Markdown parsing, link rules and
  rendering. `src/components/ToggleList.tsx`, `src/hooks/useRepositoryNames.ts`:
  reviewer, label and assignee editing. `PeopleField.tsx` finds people by name.
- `src/components/ItemCard.tsx`, `LabelChips.tsx`, `UserAvatar.tsx`, `Comment.tsx`: the
  shared look of pull requests, issues and workflow runs.
- `src/suggest.ts`, `src/components/SuggestField.tsx`: issue and people suggestions,
  loaded when first needed and kept for five minutes. `CoAuthorField.tsx` adds the
  history's authors to suggest co-authors, leaving out the user and those already added.
- `src/alerts.ts`, `src/hooks/useAlerts.ts`, `src/components/NotificationSettings.tsx`:
  what is new since the last check, polling and the notification switches.
  `src/mutes.ts`: workflows muted on this device. Coming back to the window soon after
  a desktop notification opens its pull request or run.
- `src/inbox.ts`, `src/components/InboxButton.tsx`: the bell's on-demand search for
  items needing the user, and the read state kept on this device.
- `src/hiddenRefs.ts`: branches hidden from the graph, passed to `history` as exclusions.
- `src/conventions.ts`: Conventional Commits types and scopes found in history, and the
  per-repository sign-off choice.
- `src-tauri/src/templates.rs`, `src/hooks/useTemplates.ts`,
  `src/components/TemplatePicker.tsx`: pull request, issue and commit templates read at HEAD.
- `src/workflowInputs.ts`, `src/components/RunWorkflow.tsx`: starting workflows by hand.
- `src/openRequests.ts`, `src-tauri/src/open_requests.rs`: folders and links opened from
  outside. `src/components/GitIdentity.tsx`: the global name and email.
- `src/commitDraft.ts`: message loading/restoration and deduplicated issue-closing
  trailers. Draft storage is owned by `App.tsx`, independently of persistent view
  preferences.
- `src/images.ts`: image byte sizes and percentage differences;
  `src-tauri/src/paths.rs`, `src/paths.ts`: reversible path encoding/display.
- `src/graph.ts` and `src/diff.ts`: pure graph/diff algorithms with unit tests.
- `src/historyIndex.ts`: reference grouping, loaded search indexes, graph lane
  widths and visible diff rows. Preserve original diff identities when virtualizing.
- `src/mergeDiff.ts`, `src/mergeNavigation.ts`, `src/wordDiff.ts`: bounded comparisons
  against Base, corresponding-line mapping, navigation and word highlights.
- `src/components/CodeEditor.tsx`, `src/components/MergeSource.tsx`: editable and
  read-only syntax layers, virtualized line numbers and merge-pane scrolling.
- `src/components/ChoicePicker.tsx`: shared themed choice menus with accessible
  labels, keyboard navigation and dismissal behavior.
- `src/branchPolicy.ts`, `src/hooks/useBranchPolicy.ts`: branch-protection policy
  lookup and advisory warnings; missing rules are not proof of an unprotected branch.
- `src/activity.ts`, `src/components/WorkspaceDialog.tsx`: operation metadata and
  local repository groups. Detailed operation output stays in memory.
- `src-tauri/src/git.rs`: direct Git execution, structured parsing and serialized mutations.
- `src-tauri/src/github.rs`: GitHub OAuth, API access and OS-vault storage.
- `src-tauri/src/credentials.rs`: authenticated loopback ASKPASS bridge.
- `src-tauri/src/selected_commit.rs`: temporary-index commits and index reconciliation.
- `src-tauri/src/history_tools.rs`: guarded operation undo, bisect, bounded patch
  import/export and Trash-backed whole-file discards. Tests redirect Trash into
  temporary directories rather than using the real operating-system Trash.
- `src-tauri/src/conflicts.rs`: conflict parsing, validation and guarded saves.
- `src-tauri/src/image_preview.rs`, `src-tauri/src/file_actions.rs`: image limits and
  validated file opening, ignore and discard operations.
- `src-tauri/src/repository_watch.rs`: debounced worktree/Git directory notifications.
- `src-tauri/src/lib.rs`: Tauri command contracts, settings and service wiring.
- `src/productionWebview.ts`, `src-tauri/tauri.dev.conf.json`: release browser guards
  and the development-only DevTools override.
- `scripts/app-version.mjs`, `scripts/tauri.mjs`: the app version is the highest
  stable `vMAJOR.MINOR.PATCH` tag in HEAD's history. `vite.config.ts` injects it
  as `__APP_VERSION__`, and the npm `tauri`, `desktop` and `build:*` scripts pass
  it to the Tauri CLI with `--config`, so local builds match the latest release.
  Without Git or tags it falls back to `package.json`; tagged release builds
  synchronize npm, Cargo and Tauri versions before packaging.
- `tests/ui/`: browser tests with mocked desktop IPC plus real browser sandbox flows;
  neither accesses live accounts or real repositories.

Use explicit operation names at the bridge; do not pass shell commands from the UI.
Backend mutations acquire a lock keyed by the common Git directory, including
linked worktrees. Frontend request generations prevent stale history/details from
overwriting a newly selected repository or commit. Filesystem notifications are
debounced; status reads disable optional Git locks to avoid refresh loops.
