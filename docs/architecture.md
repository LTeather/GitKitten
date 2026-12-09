# Architecture

[Developer guide](development.md) · [Repository rules](../AGENTS.md) · [Performance](performance.md) · [GitHub integration](github.md)

This guide explains how GitKitten's parts fit together. For a file-by-file index, see
the [code map in AGENTS.md](../AGENTS.md#code-map); for the rules each area must keep,
see its [implementation conventions](../AGENTS.md#implementation-conventions).

## Overview

```text
 React UI (src/components, src/hooks)
        │  typed calls
        ▼
 src/api.ts ──────────── in the browser ──────────▶ src/sandbox/ (in-memory Git and GitHub)
        │  Tauri IPC
        ▼
 src-tauri/src/lib.rs   (Tauri commands, settings, service wiring)
        │
        ├─▶ git.rs and focused services ──▶ installed git, with argument arrays
        ├─▶ github.rs, github/* ──────────▶ GitHub REST and fixed GraphQL
        └─▶ OS vault, watcher, notifications, updater
```

- React renders the interface and calls named commands through `src/api.ts`, typed by
  `src/types.ts`. The UI never sends shell commands.
- Tauri routes each command to a Rust service, which runs installed Git directly or
  calls GitHub.
- Outside Tauri, `src/main.tsx` installs the sandbox first, and the same bridge answers
  from memory. Keep command contracts, serialized field names and sandbox behaviour in
  step.

## Frontend

- **`App.tsx`** composes the window: toolbar, sidebar tabs (Changes and Repository),
  history graph, diff and GitHub panels, dialogs. It owns commit drafts and the history
  filter choice.
- **Hooks** hold state with a lifecycle: `useRepository` (navigation, refresh and
  mutations), `useCommitSelection`, `useRemoteStatus`, `useTransfer`, `useAlerts`,
  `useGitHubAuth` and others.
- **Pure modules** (`graph.ts`, `diff.ts`, `historyIndex.ts`, `mergeDiff.ts`,
  `historyFilter.ts`, `suggestions.ts`, …) have adjacent Vitest tests. Prefer adding
  logic there rather than in components.
- **Shared components** keep the look consistent: `ChoicePicker` for menus, `ItemCard`,
  `LabelChips`, `UserAvatar` and `Comment` for GitHub lists, `Fold` for sections that
  unfold, and `SuggestField` for text GitHub reads (issue and people suggestions that
  never take Ctrl/⌘+Enter).

### Interface structure

`ChangesPanel.tsx` owns working-file selection, the change totals, the compact commit
composer and the last-commit/amend panel. Totals cover all changed files, even when the
list is filtered or files are unticked.

The repository picker and clone dialog group repositories by GitHub owner while keeping
pins, workspaces, filtering and keyboard navigation. Commit drafts are stored per
repository on this device; signing out clears them, an expired session does not.

The command palette (`Ctrl+K` / `⌘K`) searches available actions, branches and
repositories. It shares the `appMenu.ts` handler registry with the macOS menu bar, so
enabling conditions and guards stay identical. Keyboard help comes from `shortcuts.ts`.

## Backend

`src-tauri/src/lib.rs` declares the Tauri commands and wires up services. The largest is
`git.rs`, which runs Git and parses its output; focused modules sit beside it:

- `selected_commit.rs`: commits from a temporary index;
- `history_tools.rs`: operation undo, bisect, patches and Trash-backed discards;
- `conflicts.rs`, `recovery.rs`, `branch_cleanup.rs`, `starter.rs`, `templates.rs`;
- `transfer.rs`: progress and cancelling for network operations;
- `repository_watch.rs`: debounced filesystem watching;
- `github.rs` and `github/`: OAuth, the vault, REST calls and the fixed GraphQL queries;
- `credentials.rs`: the authenticated ASKPASS bridge for Git transport;
- `open_requests.rs`, `quitting.rs`, `background.rs`, `app_menu.rs`: app lifecycle.

## Repository operations

- **Locking.** Repository mutations share a lock keyed by the common Git directory, so
  linked worktrees share it too. Refresh reads set `GIT_OPTIONAL_LOCKS=0`.
- **Watching.** Filesystem notifications are debounced. The watcher reports
  `working-files-changed` only when no Git file changed, which skips reading history;
  anything uncertain is `repository-changed`.
- **Stale results.** Frontend request generations reject responses for a repository,
  commit or diff that is no longer selected.
- **Commits.** Checkboxes select working-tree content, independently of Git's index.
  `selected_commit.rs` validates fresh content, builds a temporary index, commits it
  and reconciles the selected paths, keeping unticked staging and working files. A
  commit that succeeds but fails reconciliation is reported and never retried
  automatically.
- **Discards.** Partial discards change only the working file; whole-file discards go
  to the system Trash first.
- **Guards.** Conflict editors reject stale saves and unresolved markers. History
  rewrites, undo, force push and branch deletion revalidate the commits the user saw.

## History, diffs and search

- **Graph.** History loads in pages of 250. `historyIndex.ts` caches reference groups,
  search matches and lane widths between scrolls; unchanged commit arrays are reused on
  refresh. The graph and changed-file rows are memoized and virtualized.
- **Filters.** `historyFilter.ts` holds the author and date filters. Loaded commits that
  fail them are dimmed; **Search all history** sends the same filter to `search_history`,
  which turns it into bounded, literal `git log` options.
- **Signatures.** `commit_signature` reads the commit object and asks Git (`%G?`) how the
  signature looks to this device's tools. It reports `good`, `untrusted`, `expired`,
  `revoked`, `bad` or `unknown`, and returns nothing for unsigned commits. GitHub's own
  **Verified** state takes precedence in the UI.
- **Find.** `diffFind.ts` searches parsed lines, never rendered rows, literally and
  case-insensitively, up to 5,000 matches.
- **Display.** Text sizes are 10, 11 (default), 13 and 15 pixels. Wrapping is limited to
  2,000 lines (`WRAP_LIMIT`) because wrapped rows cannot use fixed-height
  virtualization. Display changes keep the original hunk and line identities.
- **Merge editor.** `mergeDiff.ts`, `mergeNavigation.ts` and `wordDiff.ts` compare each
  side with Base within bounds, map corresponding lines for synchronized scrolling and
  add word highlights. `CodeEditor.tsx` and `MergeSource.tsx` draw text-only syntax
  layers that never change the edited text.

See [performance checks](performance.md) before changing these paths.

## Device-local preferences

These live in local storage and never contain tokens:

- pins (`pins.ts`), at most 50 repositories and 50 refs per repository;
- hidden branches (`hiddenRefs.ts`), passed to `history` as validated `--exclude` options;
- inbox read state (`inbox.ts`), only item keys and times;
- muted workflows (`mutes.ts`), commit drafts (`commitDraft.ts`) and pending review
  comments (`reviewDraft.ts`);
- view restoration (`session.ts`) and queued settings writes (`settingsStore.ts`).

## Branch cleanup

`branch_cleanup.rs` lists local branches merged into the default branch or with a gone
upstream. It excludes the default branch and branches checked out in any worktree, and
shows unique-commit counts. Before deleting, it revalidates every selected name and OID
against a fresh list while holding the repository lock. It is not a remote prune.

## Avatars

Graph avatars are fetched one request at a time, up to 60 requests per repository and
session, each covering 100 commits. Unresolved authors are retried through up to three
published commits, and failures wait a minute. No-reply emails that carry a GitHub
account ID give the avatar directly. If commit lookup fails, a public-profile lookup is
used only when its email matches exactly. Results are cached for the session; missing or
offline authors keep their initials. Enterprise images come through the desktop as data
URLs.

## Transfers, opening requests and Git settings

- **Transfers.** `transfer.rs` tracks one network operation and emits its phase, an
  optional percentage, and Git's reported size and speed. `useTransfer.ts` ties events to
  the operation and path. Percentages restart for each phase.
- **Pull** fetches first, then settles the transfer before the local merge or rebase.
  Once settled, cancelling can no longer stop the process or interrupt ref and index
  changes.
- **Cancelling** stops the network process and its helpers; it cannot undo work the
  server already accepted. A cancelled clone removes its destination only if that was
  missing or empty beforehand. A failed submodule initialization leaves the main clone
  usable and is reported.
- **Opening requests.** Folders and `openRepo` links go through `open_requests.rs` and
  the single-instance handler. The frontend waits for sign-in and explicit confirmation
  before cloning or switching branches. Registering for GitHub Desktop links is opt-in,
  and tests must never register handlers on the real system.
- **Git settings.** Identity writes global `user.name` and `user.email` through fixed
  commands; repository overrides still apply. Workflow dispatch inputs come from YAML
  parsed as data with `yaml`, and only validated workflow, ref and input values are sent.

For these paths, use the existing `tests/ui/transfers.spec.ts`,
`tests/ui/opening.spec.ts` and `tests/ui/pull-requests.spec.ts` scenarios plus the
relevant Rust tests, isolated from live credentials, real remotes and installed
protocol handlers.

## Styles and motion

`src/styles/main.scss` is the only stylesheet entry point, imported by `src/main.tsx`.
It loads partials in cascade order: `_base.scss` (global defaults), `_app.scss`
(application styles), `_theme.scss` (palettes and appearance) and `_motion.scss`
(motion tokens and animations). Theme and accent values stay runtime CSS custom
properties, so appearance changes need no recompiling. Vite compiles Sass with the
pinned `sass` package, and production builds minify CSS with Lightning CSS
(`build.cssMinify` in `vite.config.ts`).

Motion follows the system until overridden in Settings. `useAppearance` sets one root
`data-motion` attribute, and `_motion.scss` uses it for the global reduced mode.
Scripted animations go through `play` in `src/motion.ts`, which checks the same
attribute. Display and motion settings save through the serialized settings queue.

## App version

`scripts/app-version.mjs` takes the highest stable `vMAJOR.MINOR.PATCH` tag reachable
from HEAD, falling back to `package.json` without Git or tags. `vite.config.ts` injects
it as `__APP_VERSION__`, and the npm `tauri`, `desktop` and `build:*` scripts pass it to
the Tauri CLI (`scripts/tauri.mjs`), so local builds match the latest release. Release
builds synchronize the npm, Cargo and Tauri versions before packaging.
