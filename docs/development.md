# GitKitten developer guide

[Back to the public overview](../README.md) · [Repository guidance](../AGENTS.md)

Commands and source paths in this guide are relative to the repository root.

A local-first visual Git client for Windows, macOS and Linux. Built with Tauri 2,
Rust, React and TypeScript, with an original purple kitten identity.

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
`_theme.scss` for palettes and appearance overrides. Keep runtime theme and accent
values as CSS custom properties so appearance changes apply without recompiling.

Vite compiles SCSS using the pinned `sass` development dependency. Production
builds explicitly minify the generated CSS with Lightning CSS through
`build.cssMinify` in `vite.config.ts`.

## Features

- Colourful, virtualized commit graph; branch filters and search within loaded history.
- Open, initialize and clone repositories; recent repository list.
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
- File history passes a literal pathspec to `git log` (renames are not followed, as
  `--follow` cannot combine with the graph's parent rewriting). Blame parses
  `git blame --porcelain` for working files up to 2 MB.
- Open in editor uses the chosen editor's URL scheme, or starts a chosen absolute
  program path directly with the file as its only argument, never through a shell.
- Unified/split diffs, syntax-highlighted source, line counts and commit details.
  Supported images show before/after previews; other binary files show an indicator.
  Text previews are limited to 2 MB, images to 10 MB per image. Syntax highlighting
  falls back to plain text above 200,000 characters.
- Changes tab with file filtering, multi-selection and file/hunk checkboxes;
  Branches tab with collapsible reference sections and GitHub access. File context
  menus offer discard, ignore rules, path copying, reveal and external opening.
  Native external actions are disabled in the browser sandbox.
- Searchable branch picker and a state-aware sync control: publish an untracked
  branch, pull incoming commits, push outgoing commits or fetch when up to date.
- Local branch creation/checkout/deletion, tags, fetch, pull and push. Stashes have
  a file/diff preview, including untracked files and supported images, before
  apply/pop/drop; destructive actions verify the stash's expected identity.
- Pull like GitHub Desktop: fast-forward when possible, otherwise merge (or rebase
  when `pull.rebase` is set); fast-forward-only pull from the sync menu.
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
- Rebase the current branch onto another branch (merge commits are flattened).
  Squash, fixup, reorder or drop unpushed commits from a commit's menu; this runs
  Git's interactive rebase with a todo list built from checked commit IDs.
- Force push (with lease) from the sync menu when the branch has diverged. The
  lease names the remote commit last seen, so a background fetch cannot turn it
  into an overwrite, and `--force-if-includes` is added.
- Publish a repository that has no remote: create it on GitHub, add origin, push.
- Drag a commit onto the current branch to cherry-pick it, or a branch to merge it.
- Committing a file over 50 MB that Git LFS does not store asks for confirmation
  first, since GitHub rejects files over 100 MB.
- Conflict list, external merge tool, stage resolutions, and continue/abort for
  merges, plus continue/skip/abort for rebases, cherry-picks and reverts.
- GitHub private-repository browsing/cloning, PR browsing and branch checkout.
- Pull requests: create one from the current pushed branch, review its changed
  files, approve/comment/request changes, and merge with the methods the repository
  allows. Merges send the reviewed head SHA, so GitHub refuses them if the branch
  moved. Writes go through a fixed `github_pull` command (create, review, merge,
  comment), never a general API proxy. Pull requests show their CI checks, and
  the current branch's menu and the sync menu open the new pull request form.
- GitHub rate limits report when to try again. GitHub Enterprise avatars are
  downloaded by the desktop side and shown as data URLs, since the content policy
  cannot name a server chosen at runtime.
- Resizable sidebar, remembered window size/position/maximized state, recent
  repositories and per-repository history filter, selected commit and GitHub view.
  An existing account session reopens the last repository on launch; signing in
  during the current session leaves the welcome screen available.
- System/Light/Dark appearance, preset and custom accent colours, theme-aware
  syntax/file icons, operation toasts and a persistent branch/sync/version footer.

GitKitten uses installed Git, SSH agents and credential helpers. Git's interactive
credential requests can be answered in the app. Configure your identity and external
merge tool through your normal Git configuration. Plain force push is never exposed.
An existing `pr/NUMBER` branch is preserved when checking out a PR; fetched updates
are available under `refs/remotes/REMOTE/pull/NUMBER` for an explicit merge.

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
use an existing SSH setup or Git credential helper. OAuth requests `repo read:user`
to support private repositories and pull request writes (create, review, merge).

## Build and validate

```sh
npm run check
npm run build
npm run format:check
node --test scripts/release-version.test.mjs
npx playwright install chromium
npm run test:ui
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --manifest-path src-tauri/Cargo.toml --locked
cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings
```

Build on the target operating system. These commands build the frontend and Rust
application, then package it; `npm run build` alone builds only the frontend.

```sh
# Windows (host architecture)
npm run build:windows
# macOS (run on macOS, install the matching Rust target)
npm run build:mac:arm64
npm run build:mac:x64
# Linux (host architecture)
npm run build:linux
```

`npm run build:mac` builds a DMG for the current Mac's architecture. Windows and
Linux commands also use the host architecture. Explicit macOS architecture builds
require the matching Rust target (`rustup target add aarch64-apple-darwin` or
`rustup target add x86_64-apple-darwin`). Extra Tauri options can be forwarded, for
example `npm run build:windows -- --no-sign` for an unsigned local package.

Installers appear under `src-tauri/target[/TARGET]/release/bundle/`.
The **Build and test GitKitten** workflow builds all four desktop targets and
uploads artifacts. It does not run on pushes or pull requests; start it manually
from the Actions tab. Automatic builds happen only through the tag-triggered
release workflow.
Artifacts are unsigned for internal use. macOS signing/notarization and Windows
signing can be added using Tauri's standard release environment configuration.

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
3. Use a public GitHub repository for release downloads. The configured endpoint is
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
   its build checkout automatically; no manual version edits are needed.

5. The workflow builds and signs all four platforms into a draft GitHub Release,
   verifies the complete update manifest, then automatically publishes it as the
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
  range selection. `src/menus.ts` and `src/sync.ts`: available menu and sync actions.
- `src/appearance.ts`, `src/styles/_theme.scss`: appearance and semantic colours.
- `src/settingsStore.ts`: queued settings patches; `src/session.ts`: local view
  restoration. Never place credentials in those browser preferences.
- `src/syntax.ts`: tokenized source highlighting; `src/components/ImageComparison.tsx`:
  before/after image rendering.
- `src/sandbox/`: isolated in-memory Git/GitHub backend and seed data.
- `src/api.ts` and `src/types.ts`: typed desktop bridge and shared frontend models.
- `src/graph.ts` and `src/diff.ts`: pure graph/diff algorithms with unit tests.
- `src-tauri/src/git.rs`: direct Git execution, structured parsing and serialized mutations.
- `src-tauri/src/github.rs`: GitHub OAuth, API access and OS-vault storage.
- `src-tauri/src/credentials.rs`: authenticated loopback ASKPASS bridge.
- `src-tauri/src/selected_commit.rs`: temporary-index commits and index reconciliation.
- `src-tauri/src/conflicts.rs`: conflict parsing, validation and guarded saves.
- `src-tauri/src/image_preview.rs`, `src-tauri/src/file_actions.rs`: image limits and
  validated file opening, ignore and discard operations.
- `src-tauri/src/repository_watch.rs`: debounced worktree/Git directory notifications.
- `src-tauri/src/lib.rs`: Tauri command contracts, settings and service wiring.
- `tests/ui/`: browser tests with mocked desktop IPC plus real browser sandbox flows;
  neither accesses live accounts or real repositories.

Use explicit operation names at the bridge; do not pass shell commands from the UI.
Backend mutations acquire a lock keyed by the common Git directory, including
linked worktrees. Frontend request generations prevent stale history/details from
overwriting a newly selected repository or commit. Filesystem notifications are
debounced; status reads disable optional Git locks to avoid refresh loops.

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

## Initial-release boundaries

History loads in batches of 250, up to 50,000 commits; search covers the loaded prefix.
Text diff previews are limited to 2 MB. Supported image previews are limited to
10 MB per image; other binary content is not rendered. Non-UTF-8
filenames on Unix are not supported; use Git directly for those paths.

Existing linked worktrees can be opened. Dedicated worktree/submodule/LFS management,
line-by-line staging, interactive rebase, inline PR review comments, GitHub
Enterprise and telemetry are deferred.
Operations started in another tool are detected. Merges, rebases, cherry-picks and
reverts can be continued or aborted in GitKitten; others, such as `git am`, must be
completed in that tool or a terminal. Git is run with `GIT_EDITOR=true`, so
continuing keeps each commit's existing message.
