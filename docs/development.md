# GitKitten developer guide

[Public overview](../README.md) · [User guide](workflows.md) · [Repository guidance](../AGENTS.md)

GitKitten is a local-first desktop Git client built with React 19, TypeScript, Vite,
Rust and Tauri 2. It pairs GitHub Desktop's focused change workflow with GitKraken's
visual history and branch exploration.

Commands and paths in these guides are relative to the repository root.

## Find the right guide

| I want to…                                       | Read                                                      |
| ------------------------------------------------ | --------------------------------------------------------- |
| Use the app                                      | [User guide](workflows.md)                                |
| Find code and learn how the parts fit            | [Architecture](architecture.md)                           |
| Know the rules a change must follow              | [AGENTS.md](../AGENTS.md)                                 |
| Configure OAuth or GitHub Enterprise             | [GitHub integration](github.md)                           |
| Build installers, sign them or publish an update | [Packaging and releases](releases.md)                     |
| Measure graph and diff performance               | [Performance](performance.md)                             |
| Update artwork or README screenshots             | [Branding](branding.md) and [screenshots](screenshots.md) |

## Run locally

### Prerequisites

- Node.js 24 or later
- Stable Rust 1.94 or later
- Git 2.35 or later (2.38 or later for merge previews)
- The [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your
  platform: MSVC build tools and WebView2 on Windows, Xcode command-line tools on
  macOS, WebKitGTK 4.1 and its development libraries on Linux

### Desktop app

```sh
npm ci
npm run desktop
```

`npm run desktop` applies `src-tauri/tauri.dev.conf.json`, which turns on DevTools.
Packaged builds disable the web inspector, the browser context menu and inspection
shortcuts; keep the `devtools` Cargo feature off for releases.

The desktop app requires a GitHub sign-in before it opens any repository. Open, Clone
and New stay disabled until the account is connected, and recent repositories and
shortcuts follow the same rule. Signing out returns to the home screen. Git itself
still authenticates through your SSH agent or Git credential helper.

### Browser sandbox

```sh
npm run dev   # http://127.0.0.1:1420
```

Outside Tauri, `src/main.tsx` installs the sandbox in `src/sandbox/` before the app
loads. It answers every desktop command from an in-memory Git repository and GitHub
server seeded with a sample project (`src/sandbox/seed.ts`).

- Sign-in completes at once, and **Open a repository** opens the sample.
- Switching projects takes 0.75 seconds so the loading state can be seen.
- Reloading resets repositories, sign-in and settings.
- The sandbox is a separate chunk that the desktop app never loads.

It is not a substitute for native testing: real credentials, external file opening,
watchers and updates need the desktop app. When you change a Tauri command or its
behaviour, update the simulation and `tests/ui/sandbox.spec.ts` to match.

## Build and validate

Run the checks for the code you change:

- **Frontend changes:** `npm run check` and `npm run build`.
- **Interaction changes:** also the affected Playwright tests.
- **Rust changes:** formatting, tests and Clippy.
- **Documentation only:** check commands and relative links, format the Markdown, and
  look at any images. `npm run format:check` does not cover Markdown.

| Check                               | Command                                                                     |
| ----------------------------------- | --------------------------------------------------------------------------- |
| Frontend types and unit tests       | `npm run check`                                                             |
| Production frontend bundle          | `npm run build`                                                             |
| Source and configuration formatting | `npm run format:check`                                                      |
| Release and version scripts         | `node --test scripts/*.test.mjs`                                            |
| Browser interactions                | `npm run test:ui`                                                           |
| Rust formatting                     | `cargo fmt --manifest-path src-tauri/Cargo.toml --check`                    |
| Rust tests                          | `cargo test --manifest-path src-tauri/Cargo.toml --locked`                  |
| Rust linting                        | `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings` |

Install Chromium once with `npx playwright install chromium`. Browser tests come in two
kinds, and both are needed: tests with mocked desktop IPC, and tests that drive the real
UI against the sandbox.

Use disposable repositories and mock accounts. Never test destructive operations
against this checkout.

### Continuous integration

CI does not run on pushes or pull requests. Run checks locally, or start **Build and
test GitKitten** by hand in GitHub Actions to check and package Windows x64, Apple
Silicon macOS and Linux x64. The workflows use Node.js 26. Intel Mac builds are paused.

For packages, side-by-side test builds and updates, see
[packaging and releases](releases.md).

### Performance

[Performance checks](performance.md) describes the measured workloads.
`node scripts/benchmark.mjs` creates a temporary repository and times Git and frontend
work without network access; `--baseline` compares against the older graph scans. These
timings are not memory measurements or product guarantees.

When changing graph or diff virtualization, run
`npm run test:ui -- tests/ui/repository-checks.spec.ts`. Merge editor changes also need
the relevant `tests/ui/conflicts.spec.ts` checks, which cover scrolling, navigation,
syntax layers, word highlights and stale-save guards.

## File icons

File lists use [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme)
icons (MIT) from the pinned `material-icon-theme` dev dependency. A Vite plugin
(`scripts/file-icons.mjs`) reads the package manifest and bundles the SVGs directly from
npm, light variants included. There are no copied icons or generated maps to maintain:
to update, upgrade the package and run the frontend checks and build. The build places
the licence in `dist/licenses/`. Interface controls use Lucide icons from
`lucide-react`.

## Current limits

### History and previews

- History loads 250 commits at a time, up to 50,000. Search highlights loaded
  commits; **Search all history** runs a separate bounded query.
- Text diffs are previewed up to 2 MB, and images up to 10 MB each. Other binary
  content is not shown.
- Blame is limited to 2 MB.
- File history uses a literal path and follows renames from HEAD or the selected
  branch, as far as Git's rename detection allows.
- Branch comparison is bounded and starts from the merge base, as a pull request does.
  It is not a general repository-wide diff tool.

### File names

On Linux, file names that are not valid UTF-8 work and appear with escapes such as
`caf\xE9.txt`. `src-tauri/src/paths.rs` maps each invalid byte to a private-use
character and back, so names survive the trip through the frontend. The repository
folder's own path must be UTF-8. Windows cannot represent such names: they appear in
history there, but their diffs cannot be opened.

### Repository tools

- **Worktrees:** add, open and remove.
- **Submodules:** status, open, add, remove, and initialize or update one or all
  recursively. Removal refuses modified or untracked files and keeps the stored module
  history.
- **Git LFS** must be installed separately. GitKitten can initialize it, manage tracking
  patterns and download LFS files. Tracking a pattern does not migrate files already
  committed.

### History editing and pushing

- Squash, fixup, reorder and drop need a clean working tree and a valid first-parent
  range. Plans that span merges keep the merges and cannot reorder them.
- Rewriting or rewording pushed commits needs explicit confirmation.
- Cherry-picking onto another branch, or onto a new one, switches to it first, so it
  needs committed or stashed changes; untracked files may stay.
- Amend, undo and reset refuse to rewrite commits a remote branch contains.
- Force push is offered only for diverged tracking branches. It leases on the remote
  commit the user confirmed and adds `--force-if-includes`; plain `--force` is never
  available.

### Operations started elsewhere

Operations started in another tool are detected. Merges, rebases, cherry-picks and
reverts can be continued or aborted in GitKitten; others, such as `git am`, must be
finished in that tool. Git runs with `GIT_EDITOR=true`, so continuing keeps each
commit's existing message.

### GitHub and native features

- GitHub Enterprise needs a reachable HTTPS GitHub Enterprise Server with a public OAuth
  client registered with device flow.
- Sandbox success does not prove that real OAuth, signing, SSH, file actions, watchers
  or installer updates work; test those in the desktop app.
