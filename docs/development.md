# GitKitten developer guide

[Back to the public overview](../README.md) · [Repository guidance](../AGENTS.md)

Commands and source paths in this guide are relative to the repository root.

A local-first visual Git client for Windows, macOS and Linux. Built with Tauri 2,
Rust, React and TypeScript, with an original purple kitten identity. Its product
direction blends GitHub Desktop's focused change workflow with GitKraken's visual
history and branch exploration. See [everyday workflows](workflows.md) for usage.

Keep the public README brief: its role is to show potential users the main
capabilities and how to start. Operation details belong in [workflows](workflows.md),
build/release details here, and measured workloads in [performance](performance.md).

## Run locally

Install Node.js 24+, a current stable Rust toolchain (1.94+), and Git 2.35+.
Install the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/):
MSVC build tools and WebView2 on Windows; Xcode command-line tools on macOS;
WebKitGTK 4.1 and development libraries on Linux.

```sh
npm ci
npm run desktop
```

Packaged builds disable the web inspector, browser context menu and inspection
shortcuts. `npm run desktop` applies `src-tauri/tauri.dev.conf.json` to enable
DevTools during development. Keep the `devtools` Cargo feature disabled for releases.

`npm run dev` serves the browser sandbox: outside Tauri, `src/main.tsx` installs
`src/sandbox/` before the app loads, answering every desktop command from an
in-memory Git repository and GitHub server seeded with a sample project
(`src/sandbox/seed.ts`). Sign-in completes instantly, "Open a repository" opens the
sample, and supported commands run against the simulation; reload to reset its
repositories, sign-in and settings. This is not a substitute for native integration
tests: external file opening, real credentials, watchers and updates need desktop
validation. The sandbox is a
separate chunk the desktop app never loads. When you change a Tauri command or its
behaviour, update the simulation and `tests/ui/sandbox.spec.ts` to match.

Real repository access requires the desktop app and GitHub sign-in. The home screen
keeps Open, Clone and New disabled until the account is connected; recent repositories
and keyboard shortcuts follow the same gate. Signing out returns to the home screen.
Git transport still uses your configured SSH agent or Git credential helper.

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

## Features

- Colourful, virtualized commit graph; branch filters and search highlights within
  loaded history, plus an explicit Search all history action for older commits.
- Graph labels distinguish local branches, remote branches and tags, with author
  avatars or initials. Default and recently used branches have dedicated ordering;
  branch comparison shows commits and changed files relative to the merge base.
- Open, initialize and clone repositories; recent repository list. Clones include
  submodules; a submodule that fails is reported without undoing the clone.
- New repositories with GitHub's `.gitignore` and licence templates
  (`src-tauri/src/starter.rs`, `src/components/NewRepositoryDialog.tsx`). Templates
  download before `git init`, and existing files are never replaced.
- A question before closing while Git works (`src-tauri/src/quitting.rs`,
  `src/components/QuitDialog.tsx`). Commands that change a repository hold a guard;
  `quit-blocked` and `work-finished` events drive the dialog. The macOS menu has its own
  Quit item because the system one cannot be held back.
- Progress and cancelling for user-started clones, fetches, pulls and pushes
  (`src-tauri/src/transfer.rs`). Git runs with `--progress`; its progress lines become
  `transfer-progress` events and stay out of error messages. `cancel_transfer` stops
  Git and the processes it started, but only until Git begins updating references.
- Working-tree review and commits of whole files, chosen hunks or chosen lines.
  Checkboxes select working-tree content, independently of existing staging. The
  backend regenerates the diff, refuses if an excluded hunk changed, and commits
  through a temporary index. Left-out lines are removed from the patch as
  `git add -p` does (additions dropped, removals kept as context), pairing the n-th
  removal with the n-th addition in each block so kept lines stay in place, and the
  patch is applied with `git apply --cached --recount`. It then reconciles selected index entries with the new HEAD while
  preserving unchecked staging and the worktree. New, deleted, renamed and binary
  files are committed whole.
- Discarding chosen lines reverse-applies a patch of just those lines to the working
  file (other changes count as already made), leaving Git's index alone.
- Amend, undo and reset only rewrite commits no remote branch contains; reset keeps
  the removed commits' changes staged. Remote tag pushes and deletions, remote
  management and partial stashes are fixed actions validated in Rust.
- File history passes a literal pathspec to `git log --follow`, following renames
  from HEAD or the selected branch. Blame parses
  `git blame --porcelain` for working files up to 2 MB.
- Open in editor uses the chosen editor's URL scheme, or starts a chosen absolute
  program path directly with the file as its only argument, never through a shell.
- Unified/split diffs, syntax-highlighted source, line counts and commit details.
  Supported images show before/after previews; other binary files show an indicator.
  Text previews are limited to 2 MB, images to 10 MB per image. Syntax highlighting
  falls back to plain text above 200,000 characters.
- Changes tab with file filtering, multi-selection and file/hunk/line checkboxes;
  Branches tab with collapsible reference sections and GitHub access. File context
  menus offer discard, ignore rules, path copying, reveal and external opening.
  Native external actions are disabled in the browser sandbox.
- Searchable branch picker and a state-aware sync control: publish an untracked
  branch, pull incoming commits, push outgoing commits or fetch when up to date.
- Background fetches update the open repository every five minutes and other
  recent projects every fifteen minutes, with the first other-project fetch after
  thirty seconds. Recent projects show ahead/behind counts. Fetch updates tracking
  refs only; it does not pull. The current repository skips background fetch while
  a mutation is running, and failures are quiet.
- Local branch creation/checkout/deletion, tags, fetch, pull and push. Stashes have
  a file/diff preview, including untracked files and supported images, before
  apply/pop/drop; destructive actions verify the stash's expected identity.
- Pull like GitHub Desktop: fast-forward when possible, otherwise merge (or rebase
  when `pull.rebase` is set); fast-forward-only pull from the sync menu. A pull is a
  cancellable `git fetch` and then a merge or rebase that always finishes. Setups this
  does not cover, such as `submodule.recurse`, use a plain `git pull` without cancelling.
- Conflict editor: choose current, incoming or both for each conflict, edit by
  hand, or keep a whole version (including accepting a deletion). Saving writes
  the file and stages it, and is refused if the file changed on disk after it was
  opened. Binary, symlinked and over-2 MB files use whole-version choices or an
  external merge tool.
- Right-click menus. Commits: create a branch or tag there, cherry-pick, revert,
  check out (detached), copy the SHA or a tag, view on GitHub. Branches and tags
  (sidebar rows, their `···` button, or labels in the graph): check out, merge,
  rebase, show history, create a branch from them, copy the name, delete. Items
  that cannot run are disabled with the reason as their tooltip. Menu rules live in
  `src/menus.ts`.
- Ctrl/Shift-click commits to cherry-pick several at once (oldest first, validated
  IDs, no merges). Keyboard: Shift+arrows, Space and Esc pick; Menu/Shift+F10 opens actions. Copy a commit as a `git format-patch` patch, or apply a pasted or chosen-file
  patch to the working files with `git apply` (atomic, 5 MB limit; Git refuses paths
  outside the repository).
- Undo the last merge, pull, cherry-pick, revert, rebase, rewrite, reword, reset,
  or branch/tag deletion. The backend journals one entry per worktree for the session
  and checks it still applies (same branch, tip unchanged, no operation in progress).
  Branch moves use `reset --keep` (`--soft` to undo a reset) and are refused when
  the dropped commits are on a remote, except commits a pull brought in.
- Bisect from a known-good commit to HEAD with good/bad/skip marks and a found-commit
  banner; requires no tracked changes. History search can also find commits that
  added or removed text (`git log -S`, bounded to 200 results).
- Annotated tags with an optional message. Discarding whole files moves the current
  versions to the system Trash/Recycle Bin first (`trash` crate); tests redirect this
  to a temporary folder.
- Rebase the current branch onto another branch while preserving merges.
  Squash, fixup, reorder or drop commits from a commit's menu; pushed history
  requires explicit confirmation. This runs Git's interactive rebase with validated
  commit IDs. Plans across merges retain first-parent order and keep merge commits;
  reordering is disabled for those ranges.
- Force push (with lease) from the sync menu when the branch has diverged. The
  lease names the remote commit last seen, so a background fetch cannot turn it
  into an overwrite, and `--force-if-includes` is added.
- Publish a repository that has no remote: create it on GitHub, add origin, push.
- Clone dialog supports GitHub repository search or a remote URL. Worktrees can be
  listed, added on an existing branch, opened and removed subject to Git's checks.
  The linked-repository dialog shows recursive submodule status and can open,
  initialize or update individual submodules, update them all recursively, and
  add or remove submodules with guarded removal. When Git LFS is installed, it can
  initialize LFS locally, manage tracking patterns and download LFS files.
- Drag a commit onto the current branch to cherry-pick it, or a branch to merge it.
- Diff context and whitespace options are display-only. They disable hunk/line
  controls and must never prune commit selections against a filtered patch.
- Choice lists share `ChoicePicker`, including Theme and Accent. Keep its menu
  keyboard support, focus restoration, custom tooltips and viewport positioning
  when adding options. Free-form worktree branch names remain a separate input.
- Repository workspaces use local layout storage, separate from settings and
  tokens. Workspace fetches use the same serialized mutation service as other Git
  actions. The activity log persists only operation metadata; Git output remains
  in memory because it may contain credentials or hook output.
- Three-way merge sources read bounded index stages under the repository lock.
  Saving still requires the unchanged worktree content opened by the editor.
- Terminal launching accepts only a repository path and fixed platform programs,
  never shell command text. Submodule removal uses Git's guarded removal without
  force; LFS initialization is repository-local and never migrates history.
- Committing a file over 50 MB that Git LFS does not store asks for confirmation
  first, since GitHub rejects files over 100 MB.
- Conflict list, external merge tool, stage resolutions, and continue/abort for
  merges, plus continue/skip/abort for rebases, cherry-picks and reverts.
- GitHub private-repository browsing/cloning, PR browsing and branch checkout.
- Pull requests: create one from the current pushed branch, review its changed
  files, approve/comment/request changes, and merge with the methods the repository
  allows. Merges send the reviewed head SHA, so GitHub refuses them if the branch
  moved. Writes go through a fixed `github_pull` command (create, review, merge,
  comment, edit, close, reopen, reviewer, draft), never a general API proxy. GitHub
  changes draft state only through GraphQL, so `draft` sends one of two fixed mutations. Pull requests show their CI checks, and
  the current branch's menu and the sync menu open the new pull request form.
- Pull requests show each reviewer's latest decision and a conversation merged from
  `pull_reviews` and `issue_comments`. `src/paging.ts` reads up to ten pages of 100.
- Inline PR comments and replies render alongside their diff lines; new comments
  validate the path, line/side and head SHA. Co-authors become commit trailers;
  GitHub's verification response controls the Verified badge in commit details.
- Settings supports VS Code, VS Code Insiders, Cursor or a custom editor, and
  global Git commit signing with GPG, SSH or X.509. Private signing keys are not
  handled by the app. Appearance, editor and server settings have their own save
  paths; changing the Git executable requires its section's Save button.
- GitHub rate limits report when to try again. GitHub Enterprise avatars are
  downloaded by the desktop side and shown as data URLs, since the content policy
  cannot name a server chosen at runtime.
- Resizable sidebar, remembered window size/position/maximized state, recent
  repositories and per-repository history filter, selected commit and GitHub view.
  An existing account session reopens the last repository on launch; signing in
  during the current session leaves the welcome screen available.
- System/Light/Dark appearance, preset and custom accent colours, theme-aware
  syntax/file icons, operation toasts and a persistent branch/sync/version footer.
- GitHub Issues: paginated open/closed lists, create/comment/close/reopen,
  issue-derived branch names and a Close with commit action. Closing via a commit
  adds a trailer to the draft; GitHub performs the close when it reaches the
  default branch. Labels and assignees change through fixed `github_issue` actions.
  `github_search_issues` quotes search words and labels so they stay literal.
- Pull request and issue text is parsed with `marked`'s lexer and rendered as React
  elements: HTML stays text and images become links. Links outside GitHub show their
  address before `open_external`, which accepts only http(s) without credentials.
- Notifications: GitHub pushes events only to web servers, so `src/hooks/useAlerts.ts`
  polls `github_alerts` (review requests, failing pull requests) every 60 seconds and
  `github_started_runs` for the open project every 60 seconds, or 15 while a run is
  under way. Up to ten recent projects are checked every five minutes. The first
  check only records what exists; seen keys are kept in local storage.
- GitHub Actions: paginated workflow runs, jobs, failed steps and finished-job log
  tails up to 512 KB. Re-run all/failed jobs or a failed job, or cancel a running
  workflow, through validated actions. Unfinished runs poll every ten seconds
  while the tab is mounted; background failures retain the last visible results.
- Starting workflows: `github_workflow_file` reads only `.github/workflows/*.yml|yaml`,
  `src/workflowInputs.ts` parses the `workflow_dispatch` inputs, and the `dispatch`
  action of `github_run` sends a branch and at most 25 bounded inputs.
- Opening from outside: `src-tauri/src/open_requests.rs` turns a folder argument or an
  `openRepo` link into a request the frontend collects with `open_request`. Links must
  name a repository on the configured GitHub server. They never clone or switch
  branches without the user. A second start passes its request to the running app;
  debug builds skip this because they share the installed app's identifier.
- `gitkitten://` is declared in `tauri.conf.json` (`gitkitten-local://` for local test
  builds). `x-github-client://` belongs to GitHub Desktop, so it is registered only
  from Settings, on Windows and Linux. macOS cannot register schemes at run time.
- Image comparisons show dimensions, byte sizes and the before/after size delta.
  Non-UTF-8 file paths round-trip through a reversible encoding and display as
  escaped bytes, retaining their original identity for backend calls.
- Commit drafts are kept per repository in memory until sign-out or app exit;
  undo restores a message only when there is no draft to overwrite. The activity
  log filters metadata by repository/action/status with ten entries per page;
  background fetches are excluded.
- Keyboard shortcut help uses the shared bindings in `src/shortcuts.ts`. Global
  repository shortcuts do not execute behind dialogs or context menus. A launch
  screen keeps the app inert while the initial account/repository view loads.
- The macOS menu bar is built in `src-tauri/src/app_menu.rs`. Choosing an item emits
  `menu-action`; components provide the actions with `useMenuActions`
  (`src/appMenu.ts`), which also enables and disables the items. There the menu,
  not `keydown` handlers, receives the ⌘ keys. Other platforms have no menu bar.

GitKitten uses installed Git, SSH agents and credential helpers. Git's interactive
credential requests can be answered in the app. Configure your identity and external
merge tool through your normal Git configuration. Plain force push is never exposed.
An existing `pr/NUMBER` branch is preserved when checking out a PR; fetched updates
are available under `refs/remotes/REMOTE/pull/NUMBER` for an explicit merge.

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
mode. Diff display and motion settings save through the existing serialized queue.

Graph avatars use one request at a time, up to 60 requests per repository/session,
with 100 commits per request. Unresolved authors are tried through up to three
published commits; failures wait a minute before retrying. Noreply emails carrying
a GitHub account ID can provide the avatar URL directly. Offline/missing authors
keep initials, and Enterprise images continue through the desktop data-URL path.

## GitHub sign-in: one-time build setup

Users click **Sign in with GitHub** and authorize in their browser. GitKitten's
registered public client ID is included by default, so normal builds need no
additional OAuth configuration. Users do not register their own application or
enter client IDs.

For a fork or a different OAuth registration, the build owner can override it:

1. Open [GitHub OAuth apps](https://github.com/settings/developers) and register
   GitKitten with a homepage and callback URL. Device flow does not use a callback;
   a development callback such as `http://127.0.0.1` is sufficient for registration.
2. Enable **Device Flow** on that application.
3. Set the public `GITKITTEN_GITHUB_CLIENT_ID` environment variable before building.
   No client secret is used or embedded.

PowerShell:

```powershell
$env:GITKITTEN_GITHUB_CLIENT_ID = 'your-public-client-id'
npm run desktop
# Or package a build with this client ID embedded:
npm run build:windows
```

macOS/Linux:

```sh
GITKITTEN_GITHUB_CLIENT_ID=your-public-client-id npm run desktop
```

For CI overrides, set the repository Actions variable `GITKITTEN_GITHUB_CLIENT_ID`.
An unset or empty variable uses GitKitten's registered default. A nonempty runtime
environment variable takes precedence over the build-time value and default.

Authorization uses GitHub's device OAuth flow: the browser opens automatically,
GitKitten displays the one-time code, and polling respects GitHub's interval and
slow-down responses. Cancelling stops polling. Tokens are stored in the OS vault
(Windows Credential Manager, macOS Keychain, or Linux Secret Service). A functioning
Secret Service/keyring is required for GitHub sign-in on Linux. Sign-out removes the
local token; revoke server-side access in GitHub's authorized-app settings if needed.

GitHub API tokens and Git transport credentials are separate. For cloning/pushing,
use an existing SSH setup or Git credential helper. OAuth requests `repo read:user read:org`
to support private repositories and pull request writes (create, review, merge).
Organisation access is requested during the same sign-in. The clone list includes
repositories available through ownership, collaboration and organisation membership.
Existing users should sign out and sign in again to authorize the additional scope.
GitKitten cannot grant access on an organisation's behalf: if its OAuth app policy
restricts access, grant or request GitKitten access in GitHub's authorized OAuth apps
settings. For SAML organisations, establish an active SSO session before authorizing
GitKitten; GitHub may require revoking the old authorization and signing in again.
See [GitHub's OAuth authorization guide](https://docs.github.com/en/apps/oauth-apps/using-oauth-apps/authorizing-oauth-apps).

### GitHub Enterprise Server and token renewal

While signed out, expand **Settings → GitHub account**, select the Enterprise
server option, and save the HTTPS server host and the public client ID registered
on that server. Its OAuth application must have device flow enabled. Sign out
before switching servers. The backend validates hosts and uses the selected host
for API/OAuth URLs, matching repository remotes and credential-vault entries.

When an OAuth response includes expiring access and refresh tokens, both are stored
in the OS vault and renewed before expiry. Refresh exchanges are serialized to
avoid consuming the same rotating token twice. Revoked or expired refresh tokens
require signing in again. Enterprise avatars are fetched on the desktop side and
returned as data URLs rather than expanding the webview policy dynamically.

## GitHub rendering and notifications

`Markdown.tsx` uses `marked` tokens to build React elements for PR/issue text:
headings, lists, read-only task checkboxes, tables, quotes and highlighted code.
It does not embed remote images or HTML. Image references become links, HTML
comments are omitted, and unsafe URL schemes or URLs with credentials are rejected.
Links on the selected GitHub host or github.com open through the existing GitHub
opener; other HTTP(S) destinations require a confirmation displaying the address.
PR and issue content share these rendering and link rules throughout the app.

PR management uses fixed actions for edits, close/reopen, reviewer requests and
draft changes; the draft action maps to one of two fixed GraphQL mutations.
`useRepositoryNames.ts` lazily loads at most five 100-item pages of labels or
assignable people, so those pickers are not an exhaustive list for very large
repositories. Issue text and label search terms remain literal in the backend.

`useAlerts.ts` starts checking after 15 seconds and polls review requests/failed
checks every minute. Workflow tracking covers at most ten recent projects, checks
active runs every 15 seconds, checks other projects every five minutes and schedules
a check ten seconds after a push. The first observation establishes a baseline;
it does not announce historical items. Failed PR checks and failed runs are
deduplicated, and bursts are grouped. Notices appear in-app while focused and use
the native notification bridge otherwise. Native title/body text is capped at 200
characters each. Notifications require the app to be running and obey the Settings
switches; they are separate from the open Actions tab's ten-second refresh loop.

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

## Build and validate

```sh
npm run check
npm run build
npm run format:check
node --test scripts/*.test.mjs
npx playwright install chromium
npm run test:ui
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --manifest-path src-tauri/Cargo.toml --locked
cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings
```

The workflows currently use Node.js 26. Match that runtime when reproducing CI.
For documentation-only work, run Prettier on the edited Markdown separately;
`npm run format:check` covers source/configuration paths, not Markdown docs.

Build on the target operating system. These commands build the frontend and Rust
application, then package it; `npm run build` alone builds only the frontend.

```sh
# Windows (host architecture)
npm run build:windows
# macOS (run on macOS, install the matching Rust target)
npm run build:mac:arm64
# Linux (host architecture)
npm run build:linux
```

`npm run build:mac` builds a DMG for the current Mac's architecture. Windows and
Linux commands also use the host architecture. Explicit macOS architecture builds
require the matching Rust target (`rustup target add aarch64-apple-darwin`). Intel
Mac support is paused; automated builds and releases target Apple Silicon only.
Extra Tauri options can be forwarded, for
example `npm run build:windows -- --no-sign` for an unsigned local package.

Installers appear under `src-tauri/target[/TARGET]/release/bundle/`.

### Actions build time and queued runners

Release targets run in parallel; separate release runs remain serialized so an
older release cannot finish later and replace the latest update. Each target
uploads only its own assets. The publish job alone writes `latest.json`, preventing
concurrent manifest updates from losing platforms. Failed builds leave a draft.

Both workflows use native runners for Windows x64, Apple Silicon macOS and
Linux x64. Rust dependency caches use the same per-target key
across the manual build and release workflows. Run **Build and test GitKitten** on
the default branch after toolchain or dependency changes to warm caches available
to future release tags. GitHub scopes caches by ref: one release tag cannot restore
another tag's cache, but can restore the default branch's cache. Cold builds still
compile dependencies. Manual Rust checks use the packaging target directory to
avoid compiling the same dependencies in separate host and target directories.

A queued job can still be waiting for GitHub-hosted runner capacity or account
concurrency limits. Workflow edits affect future runs; re-running an existing tag
uses that tag's workflow. Avoid cancelling and re-running a healthy queued release
just to pick up these changes; use a new stable tag containing them for the next
release.

### Local test builds

To install a test build alongside the production app, use the local variants:

```sh
npm run build:local:windows
npm run build:local:mac
npm run build:local:linux
```

They apply `src-tauri/tauri.local.conf.json`, which packages **GitKitten Local**
(`gitkitten-local`) with its own identifier. It therefore installs to a separate
location and keeps separate settings, window state and GitHub sign-in vault
entry. The local build never checks for updates, so it cannot be replaced by a
production release.
The **Build and test GitKitten** workflow builds all three desktop targets and
uploads artifacts. It does not run on pushes or pull requests; start it manually
from the Actions tab. Automatic builds happen only through the tag-triggered
release workflow.
Artifacts from this manual workflow are unsigned for internal use. Tagged releases
also work without publisher signing; signing and notarization are optional.

### Publisher signing and notarization

Publisher signing is optional and separate from the updater key below. With no
publisher configuration, tagged releases continue to build and publish all three
platforms, using the existing updater signatures. Windows publisher signing and
macOS notarization are skipped. These packages can show operating-system trust
warnings; signing does not need to be set up to continue releasing.

Unsigned macOS bundles are ad-hoc signed (`bundle.macOS.signingIdentity` is `-` in
`tauri.conf.json`). Without a complete bundle signature, Gatekeeper reports a
downloaded app as "damaged" and offers no way to open it. With ad-hoc signing,
users can choose **Open Anyway** under **System Settings → Privacy & Security**
after the first blocked launch. When signing secrets are configured,
`APPLE_SIGNING_IDENTITY` overrides this value and the release is notarized.

Once a platform's publisher configuration is supplied, the workflow requires the
complete configuration and verifies its signatures. Partial configuration fails
with the missing variable names rather than silently falling back to unsigned
packages. To require publisher signing for both Windows and macOS, set repository
Actions variable `GITKITTEN_REQUIRE_PUBLISHER_SIGNING` to `true`. Leave it unset or
`false` to keep signing optional. No accounts or credentials are created by the
workflow; the following setup is only needed to opt into publisher signing.

For Windows, the workflow uses [Azure Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations)
through Tauri's custom signing command. Create an Artifact Signing account, complete
publisher identity validation, and create a **Public Trust** certificate profile.
Create an Entra application/service principal and assign it the **Artifact Signing
Certificate Profile Signer** role for that profile. Configure a GitHub Actions
federated credential with issuer `https://token.actions.githubusercontent.com`,
audience `api://AzureADTokenExchange`, and subject
`repo:OWNER/REPOSITORY:ref:refs/tags/TAG` for the exact release tag. Add a credential
for each subsequent tag, or use an appropriately restricted flexible federated
credential policy for release tags. The workflow uses OIDC; no Azure client secret
or exportable Windows private key is required.

Set these repository **Actions variables**:

| Variable                            | Value                                          |
| ----------------------------------- | ---------------------------------------------- |
| `AZURE_CLIENT_ID`                   | Application/client ID of the Entra application |
| `AZURE_TENANT_ID`                   | Entra directory/tenant ID                      |
| `AZURE_SUBSCRIPTION_ID`             | Subscription containing the signing account    |
| `AZURE_SIGNING_ENDPOINT`            | Account's regional HTTPS endpoint              |
| `AZURE_SIGNING_ACCOUNT`             | Artifact Signing account name                  |
| `AZURE_SIGNING_CERTIFICATE_PROFILE` | Public Trust certificate profile name          |

The endpoint must match the account's region, for example
`https://weu.codesigning.azure.net`. The workflow installs the pinned Microsoft
Artifact Signing client and uses the runner's x64 Windows SDK SignTool with SHA-256
and RFC 3161 timestamps. Tauri signs the application, uninstaller and installer
during packaging, before the updater signature is created. The signing command
verifies each signature; a final check verifies the application and installer.
Signing establishes publisher identity; new releases can still show SmartScreen
reputation warnings. See [Tauri's Windows signing guide](https://v2.tauri.app/distribute/sign/windows/).

For macOS, use an Apple Developer account with a **Developer ID Application**
certificate and its private key exported as a password-protected `.p12`. Configure
these repository **Actions secrets**, following [Tauri's macOS signing guide](https://v2.tauri.app/distribute/sign/macos/):

| Secret                       | Value                                                          |
| ---------------------------- | -------------------------------------------------------------- |
| `APPLE_CERTIFICATE`          | Base64 contents of the exported `.p12`                         |
| `APPLE_CERTIFICATE_PASSWORD` | Password protecting the `.p12`                                 |
| `APPLE_SIGNING_IDENTITY`     | Full `Developer ID Application: Publisher (TEAMID)` identity   |
| `APPLE_ID`                   | Apple account email                                            |
| `APPLE_PASSWORD`             | App-specific password for notarization, not the login password |
| `APPLE_TEAM_ID`              | Apple Developer team ID                                        |

Tauri imports the certificate into its temporary build keychain, signs and
notarizes both Mac architectures, and staples the application ticket. The workflow
checks the code signature, stapled ticket and Gatekeeper assessment before the
release's publish job can run. When signing is configured or explicitly required,
missing credentials, ad-hoc identities, failed signing or failed notarization stop
publication. Failed jobs may leave draft
assets; do not publish those drafts manually. Never commit certificates or keys,
or paste them into issue reports or chat.

After account setup, validate a signed release on clean Windows and macOS machines.
Local checks cannot prove publisher verification, OIDC access or Apple's notary
service is configured successfully.

## Automatic updates (no hosted website)

The interface is bundled inside GitKitten. GitHub Releases hosts the signed update
files and `latest.json`; no website, web server or paid hosting is required.
The app checks at startup and every six hours, and Settings has a manual check.
An update banner lets the user install when ready. Windows may close the app to
run its updater; macOS/Linux show a restart button after installation. Active Git
operations disable the install/restart buttons. Offline failures never prevent
normal app use; retry from Settings.

### One-time release setup

1. Generate a signing key outside this repository:
   `npm run tauri -- signer generate -w /safe/location/gitkitten.key`.
   Back up the private key securely: future updates must use the same key.
2. Add the **contents** of `gitkitten.key.pub` as repository Actions variable
   `GITKITTEN_UPDATER_PUBLIC_KEY`. Add the private-key contents as Actions secret
   `TAURI_SIGNING_PRIVATE_KEY`, and its password as secret
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (empty if no password).
3. Use a public GitHub repository for release downloads. Publisher signing and
   notarization are optional; see [setup](#publisher-signing-and-notarization) when
   you are ready to enable them. The configured endpoint is
   `https://github.com/LTeather/GitKitten/releases/latest/download/latest.json`.
   If the source repository is private, publish assets to a separate public release
   repository and change both the endpoint and the release action's `owner`/`repo`
   inputs, using a token with access to that repository. GitHub sign-in inside the
   app does not authenticate these update downloads. Never embed a GitHub token.
4. Create and push a stable version tag, for example:

   ```sh
   git tag v0.2.0
   git push origin v0.2.0
   ```

   The tag is the release version. CI sets the npm, Tauri and Cargo versions in
   its build checkout automatically; no manual version edits are needed. Local
   builds also take their version from the latest tag in their history.
   The tag shown is an example, not an instruction to reuse an existing release.
   Choose a new stable version higher than the published one.

5. The workflow checks the frontend once, creates a draft GitHub Release, then
   builds and signs all three platforms concurrently. A single publish job assembles
   and verifies the complete update manifest after every build succeeds, then publishes it as the
   latest release. Installed apps discover it on their next update check.
   Failed builds leave a draft and do not publish a partial update. Ordinary
   commits do not publish updates. Only stable `vMAJOR.MINOR.PATCH` tags are
   accepted; prerelease tags do not enter the stable update feed. Use increasing
   versions: installed apps only offer releases newer than their current version.

Install the first updater-enabled release once manually. Subsequent releases can
be installed inside the app. Ordinary local/CI builds remain unsigned and show
"Updates are not configured for this build." For a local updater-enabled build,
set `GITKITTEN_UPDATER_PUBLIC_KEY`, run `node scripts/configure-updater.mjs`, and
build with `TAURI_SIGNING_PRIVATE_KEY` (and its password) in the environment.
The configuration script writes the public key into `tauri.conf.json`; retain it
for subsequent local builds or restore the development configuration afterward.
Updater signatures are separate from Windows code signing and macOS notarization.
Linux automatic updates use AppImage; `.deb` users should use package installation.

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
  reviewer, label and assignee editing.
- `src/components/ItemCard.tsx`, `LabelChips.tsx`, `UserAvatar.tsx`, `Comment.tsx`: the
  shared look of pull requests, issues and workflow runs.
- `src/suggest.ts`, `src/components/SuggestField.tsx`: issue and people suggestions,
  loaded when first needed and kept for five minutes.
- `src/alerts.ts`, `src/hooks/useAlerts.ts`, `src/components/NotificationSettings.tsx`:
  what is new since the last check, polling and the notification switches.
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

## Performance validation

See [performance checks](performance.md) for the existing measured workloads and
their limits. `node scripts/benchmark.mjs` creates a temporary repository and runs
local Git/frontend workloads without network access. `--baseline` compares the
older repeated graph scans. Do not interpret these timings as desktop-wide memory
measurements or product guarantees.

When changing graph/diff virtualization, exercise
`npm run test:ui -- tests/ui/repository-checks.spec.ts`. Merge editor changes also
need the relevant `tests/ui/conflicts.spec.ts` checks: scrolling, navigation,
syntax layers, word highlights and stale-save guards are part of the behavior.

## Branding

The active source is `public/brand/gitkitten-logo.png`. Run `npm run brand` to
regenerate light/dark wordmarks, transparent Windows/Linux icons and the backed
macOS icon. Preview sheets are written to the ignored `test-results/` directory.
The script preserves the original source artwork. See [branding](branding.md) for
asset details and [screenshots](screenshots.md) for README capture instructions.

## File icons

File lists use [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme)
icons (MIT), pinned as the `material-icon-theme` dev dependency. Vite reads the
package manifest and bundles SVG URLs directly from npm, including light variants.
There are no copied SVGs or generated mappings to update or commit. Upgrade the
package and run the frontend checks/build; the build includes its MIT licence in
`dist/licenses/`. Interface controls retain their existing Lucide icons, imported from `lucide-react`.

## Current boundaries

History loads in batches of 250, up to 50,000 commits. Search highlights the loaded
prefix; Search all history makes a separate bounded query across repository history.
Text diff previews are limited to 2 MB. Supported image previews are limited to
10 MB per image; other binary content is not rendered.

File names that are not valid UTF-8 work on Linux, and are shown with escapes such as
`caf\xE9.txt`. `src-tauri/src/paths.rs` maps each invalid byte to a private-use
character and back, so names survive the trip through the frontend. The path of the
repository folder itself must be UTF-8. Windows cannot represent such names: they
are listed in history there, but their diffs cannot be opened.

File history uses a literal pathspec and follows renames from HEAD or the selected
branch, subject to Git's rename detection. Blame is bounded
to 2 MB. Branch comparison is bounded and uses merge-base changes, as a pull request
does; it is not an unrestricted repository-wide diff tool.

Worktrees support add/open/remove. Submodules expose status, open, add/remove and
individual or recursive initialization/update. Removal refuses modified or
untracked checkout files and retains stored module history. Git LFS must be
installed separately; GitKitten can initialize it locally, manage tracking patterns
and download LFS files. Tracking patterns do not migrate existing committed files.

Interactive history edits require a clean working tree and a valid first-parent
range. Pushed rewrites/rewording require explicit confirmation. Merges are preserved;
plans spanning merges cannot reorder commits or change merge steps. Amend, undo
and reset remain guarded against rewriting commits contained by remote branches.
Force push is offered only for diverged tracking
branches and uses the confirmed expected remote OID as a lease, with
`--force-if-includes`; plain `--force` is never exposed.

Enterprise requires a reachable HTTPS GitHub Enterprise Server and a public OAuth
client registered there with device flow. Desktop integration and Git transport
credentials still need native validation; simulated sandbox success does not prove
real OAuth, signing, SSH, file actions, watchers or installer updates work.
Operations started in another tool are detected. Merges, rebases, cherry-picks and
reverts can be continued or aborted in GitKitten; others, such as `git am`, must be
completed in that tool or a terminal. Git is run with `GIT_EDITOR=true`, so
continuing keeps each commit's existing message.
