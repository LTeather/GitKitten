<p align="center">
  <img src="public/brand/gitkitten-app-icon.png" alt="GitKitten purple kitten logo" width="112">
</p>

<h1 align="center">GitKitten</h1>

<p align="center"><strong>Your repositories, clearly connected.</strong></p>

<p align="center">
  A local-first visual Git client for Windows, macOS and Linux.<br>
  Explore your history, review changes and keep your branches moving.
</p>

<p align="center">
  <a href="https://github.com/LTeather/GitKitten/releases">Downloads</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="docs/development.md">Developer guide</a> ·
  <a href="https://github.com/LTeather/GitKitten/issues">Report an issue</a>
</p>

![GitKitten workspace showing a colourful commit graph, branches and working changes](docs/images/workspace.png)

_The browser sandbox in Dark mode with the Default lavender accent. All repository
and account data in these screenshots is invented sample data._

## Meet GitKitten

GitKitten brings your commit history, branches and working changes into one desktop
workspace. It runs your installed Git, works with your existing SSH agent or
credential helper, and keeps repository operations on your machine. The interface
is built with React and TypeScript, backed by Rust and Tauri 2.

| Explore                                                                  | Review                                                    | Work together                                        |
| ------------------------------------------------------------------------ | --------------------------------------------------------- | ---------------------------------------------------- |
| Colourful commit graph with branch filters and search                    | Unified and split diffs, commit details and changed files | Create, review and merge GitHub pull requests        |
| Local branches, remote references, tags and stashes                      | Commit whole files, individual hunks or single lines      | Clone private repositories and check out PR branches |
| Open, create and clone repositories                                      | Resolve conflicts in-app or with your external merge tool | Fetch, pull, push, merge, squash and rebase          |
| Right-click commits and branches to cherry-pick, revert, rebase and more | Continue, skip or abort stopped rebases and cherry-picks  | Undo your last commit until it is pushed             |
| File history and line-by-line blame                                      | Discard single lines or hunks of a change                 | Push and delete tags, and manage remotes             |
| Amend the last commit or reset to an earlier one while unpushed          | Credit co-authors; GitHub-verified commits are marked     | Stash just the files you choose                      |

The **Changes** tab puts file selection, filtering and commit messages beside the
history graph. Switch to **Branches** for local branches, remote references, tags,
stashes and GitHub. The toolbar offers a searchable branch picker and a sync action
that changes between publish, pull, push and fetch according to your branch state.

### Review exactly what you want to commit

Select whole files, individual hunks or single lines (click a line's checkbox, or
drag down the gutter for several), compare unified or split diffs, and inspect
syntax-highlighted source. Supported images have before/after previews. Changed-file
menus include discard, ignore, stash, history, blame, copy path, reveal and open
actions, and right-clicking a changed line discards that line or its change. Open in
editor uses the editor you choose in Settings: VS Code, VS Code Insiders, Cursor or
another program. Stashes can be previewed before applying, popping or dropping them.

![Dark-mode split diff with syntax highlighting and checkboxes for individual hunks](docs/images/split-diff.png)

### Keep pull requests in the same workspace

Create a PR from a pushed branch, inspect changed files, submit a review and merge
using the methods allowed by the repository. GitKitten also checks out PR branches
and helps continue interrupted merges, rebases, cherry-picks and reverts.

![GitHub pull request details with review and merge controls in dark mode and the default accent](docs/images/pull-request.png)

Appearance follows your system by default, with explicit Light and Dark modes,
accent presets and a custom accent colour in Settings. GitKitten remembers its
window layout, recent repositories and per-repository view; a remembered account
session can reopen the last repository on launch. Updater-enabled builds can check
for and install new releases from inside the app.

## Getting started

Visit [GitHub Releases](https://github.com/LTeather/GitKitten/releases) for published
builds. The packaging workflow targets these platforms:

| Platform                      | Package                |
| ----------------------------- | ---------------------- |
| Windows x64                   | `.exe` installer       |
| macOS Apple Silicon and Intel | `.dmg`                 |
| Linux x64                     | `.AppImage` and `.deb` |

If a release is not available for your platform, [run from source](#run-from-source).
Windows code signing and macOS notarization are not configured in the checked-in
workflows.

1. Install [Git](https://git-scm.com/downloads) if it is not already available.
2. Launch GitKitten and choose **Sign in with GitHub**. Authorize the app in your
   browser using the displayed one-time code.
3. Open a local repository, clone a remote repository or create a new one.
4. Select a commit to inspect its changes, or use **Changes** to choose files and
   hunks or lines, enter a summary and commit to the current branch.

GitHub sign-in is currently required to open, clone or create repositories,
including local repositories. To try GitKitten without touching a real repository,
run the [browser sandbox](#run-from-source).

### Accounts and credentials

GitHub sign-in uses device authorization, with tokens stored in your operating
system's credential vault. Linux requires a working Secret Service/keyring.
Signing out removes the local token; access can also be revoked through GitHub's
authorized-app settings.

GitHub API access and Git transport use separate credentials. Configure your SSH
agent or Git credential helper for cloning, fetching and pushing. GitKitten can
show Git's interactive credential prompts in the app. Your commit identity and
external merge tool come from your usual Git configuration.

## Run from source

Install Node.js 24+, a current stable Rust toolchain (1.94+), Git 2.35+, and the
[Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
git clone https://github.com/LTeather/GitKitten.git
cd GitKitten
npm ci
npm run desktop
```

To try the interface in a browser:

```sh
npm run dev
```

The browser preview is a sandbox: Git and GitHub are simulated in the page with a
sample project, so you can try file and hunk selection, commits, branches, merges,
rebases, conflict resolution and pull requests safely. Repository and GitHub actions
stay in memory; reloading resets the simulated repositories, sign-in and settings.
Real repository access requires the desktop app. Normal builds include GitKitten's
public GitHub OAuth client ID; you do not need to register an OAuth application to
get started.

See the [developer guide](docs/development.md) for validation commands, native
packaging, OAuth overrides, updater signing and release setup.

## Current scope

GitKitten is in early development. History loads in batches of 250, up to 50,000
commits, and search covers the loaded history. Text diff previews are limited to
2 MB. Supported image formats have previews with a 10 MB limit per image; other
binary files show an indicator. Non-UTF-8 filenames on Unix are not supported.

Worktrees can be added, opened and removed; submodules can be updated and Git LFS
files downloaded, but submodules are not managed one by one. GitHub Enterprise
Server needs an OAuth app with device flow on that server, and shows avatars only
from github.com. Only unpushed commits can have their messages edited. Interactive
rebase is not implemented: rebase is non-interactive and flattens merge commits. No force-push action is exposed; pushing a rewritten published branch
requires a terminal.
Operations that cannot be continued in GitKitten need to be finished in a terminal
or the tool that started them.

## Contributing

Bug reports and focused improvements are welcome. When
[reporting an issue](https://github.com/LTeather/GitKitten/issues), include your
operating system, app and Git versions, steps to reproduce, and relevant error
messages. Remove credentials and private repository details from screenshots and
logs before sharing them.

For code changes, start with the [developer guide](docs/development.md) and
[repository guidance](AGENTS.md). UI changes should include a screenshot; changes
to Git operations should explain the expected repository state and how they were
validated. Brand assets and icon generation are covered in the
[branding guide](docs/branding.md).
