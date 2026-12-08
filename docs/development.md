# GitKitten developer guide

[Public overview](../README.md) · [User guide](workflows.md) · [Repository guidance](../AGENTS.md)

GitKitten is a local-first desktop Git client built with React 19, TypeScript,
Vite, Rust and Tauri 2. Its product direction blends GitHub Desktop's focused
change workflow with GitKraken's visual history and branch exploration.

## Find the right guide

| Task                                                   | Guide                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------- |
| Use the app                                            | [Everyday workflows](workflows.md)                            |
| Find code and understand implementation rules          | [Architecture](architecture.md) and [AGENTS.md](../AGENTS.md) |
| Configure OAuth or GitHub Enterprise                   | [GitHub integration](github.md)                               |
| Build installers, configure signing or publish updates | [Packaging and releases](releases.md)                         |
| Check graph and diff performance                       | [Performance](performance.md)                                 |
| Update artwork or README screenshots                   | [Branding](branding.md) and [screenshots](screenshots.md)     |

Commands and source paths below are relative to the repository root.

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
(`src/sandbox/seed.ts`). Sign-in completes instantly, switching
projects takes 0.75 seconds so its loading state can be seen, "Open a repository" opens the
sample, and supported commands run against the simulation; reload to reset its
repositories, sign-in and settings. This is not a substitute for native integration
tests: external file opening, real credentials, watchers and updates need desktop
validation. The sandbox is a separate chunk the desktop app never loads.
When you change a Tauri command or its
behaviour, update the simulation and `tests/ui/sandbox.spec.ts` to match.

Real repository access requires the desktop app and GitHub sign-in. The home screen
keeps Open, Clone and New disabled until the account is connected; recent repositories
and keyboard shortcuts follow the same gate. Signing out returns to the home screen.
Git transport still uses your configured SSH agent or Git credential helper.

## Build and validate

Run the checks for the code you change. Frontend changes need TypeScript, Vitest
and a production build; interactions also need the affected Playwright tests.
Rust changes need formatting, tests and Clippy. Use disposable repositories and
mock accounts; never test destructive app operations against this checkout.

| Check                               | Command                                                                     |
| ----------------------------------- | --------------------------------------------------------------------------- |
| Frontend types and unit tests       | `npm run check`                                                             |
| Production frontend bundle          | `npm run build`                                                             |
| Source and configuration formatting | `npm run format:check`                                                      |
| Release/version scripts             | `node --test scripts/*.test.mjs`                                            |
| Browser interactions                | `npm run test:ui`                                                           |
| Rust formatting                     | `cargo fmt --manifest-path src-tauri/Cargo.toml --check`                    |
| Rust tests                          | `cargo test --manifest-path src-tauri/Cargo.toml --locked`                  |
| Rust linting                        | `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings` |

Install Chromium once with `npx playwright install chromium`. Browser tests cover
mocked desktop IPC and the real UI running against the sandbox; keep both forms.
For documentation-only edits, format the changed Markdown, validate commands and
relative links, and visually inspect images. `npm run format:check` does not include
Markdown documentation.

CI does not run on ordinary pushes or pull requests. Run checks locally, or start
**Build and test GitKitten** manually in Actions for checks and packaging on Windows
x64, Apple Silicon macOS and Linux x64. The workflows use Node.js 26; use that
runtime when reproducing their environment. Intel Mac support is paused.

For native packages, side-by-side test builds and updater configuration, follow
[packaging and releases](releases.md).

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
