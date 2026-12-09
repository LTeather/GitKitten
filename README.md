<p align="center">
  <img src="public/brand/gitkitten-app-icon.png" alt="GitKitten purple kitten logo" width="112">
</p>

<h1 align="center">GitKitten</h1>

<p align="center"><strong>Your repositories, clearly connected.</strong></p>

<p align="center">
  A local-first Git client for Windows, macOS and Linux.<br>
  GitHub Desktop's focused change workflow, with GitKraken's visual history.
</p>

<p align="center">
  <a href="https://github.com/LTeather/GitKitten/releases">Download</a> ·
  <a href="docs/workflows.md">User guide</a> ·
  <a href="docs/development.md">Build from source</a> ·
  <a href="https://github.com/LTeather/GitKitten/issues">Report an issue</a>
</p>

![GitKitten workspace with changed files, the commit form and a colourful branch graph](docs/images/workspace.png)

_All screenshots show invented sample data in Dark mode with the Default accent._

## What you can do

- **See the whole story.** A visual commit graph with branch lanes, history search,
  author and date filters, branch comparison, file history and blame.
- **Commit exactly what you mean.** Pick files, hunks or single lines, read split
  and image diffs, and keep unfinished messages across restarts.
- **Change history safely.** Merge, rebase, cherry-pick, squash and reword, with
  guarded undo, lost-commit recovery and a three-way conflict editor.
- **Work with GitHub in place.** Create and review pull requests, suggest and apply
  changes, follow checks, manage issues and releases, and watch Actions runs live.
  An inbox collects what needs you. GitHub Enterprise Server is supported.
- **Stay organized.** Repositories grouped by owner, workspaces, pins, a command
  palette and branch cleanup, plus stashes, tags, worktrees, submodules and Git LFS.

GitKitten uses your installed Git, SSH agent and credential helper.

## Screenshots

### Choose exactly what goes into a commit

![Split diff with syntax highlighting and checkboxes for each hunk and changed line](docs/images/split-diff.png)

### Explore branches and filter history

![Repository tab listing branches, remotes, tags and stashes, beside history filtered to one author](docs/images/history.png)

### Resolve conflicts in a three-way view

![Three-way merge editor with Base, Current and Incoming panes above an editable result](docs/images/merge-editor.png)

### Review pull requests

![Pull request with its description, reviewers, checks, viewed files, conversation and merge controls](docs/images/pull-request.png)

### Follow GitHub Actions

![Actions tab with a failed run expanded to show its jobs, the failed step and re-run buttons](docs/images/actions.png)

## Get started

1. Download GitKitten from [GitHub Releases](https://github.com/LTeather/GitKitten/releases):
   - Windows x64: `.exe` installer
   - macOS Apple Silicon: `.dmg` (Intel Macs are not supported at the moment)
   - Linux x64: `.AppImage` or `.deb`
2. Install [Git](https://git-scm.com/downloads) if you do not have it.
3. Launch GitKitten and sign in with GitHub.
4. Open, clone or create a repository.

See the [installation notes](docs/workflows.md#install-gitkitten) for platform details.

## Good to know

- A GitHub sign-in is required, even for local repositories. Once you are signed in,
  GitKitten also starts and works offline.
- GitKitten is in active development. The [user guide](docs/workflows.md) explains
  each workflow, and the [current limits](docs/development.md#current-limits) list
  preview sizes and unsupported operations.

## Try it or contribute

Run `npm ci` and `npm run dev` to try the interface in your browser. It uses an
in-memory sandbox with sample repositories and never touches real files or GitHub
accounts. To build the desktop app, follow the [developer guide](docs/development.md).
GitKitten is built with React, TypeScript, Rust and Tauri 2.

Bug reports and focused contributions are welcome. Read the
[developer guide](docs/development.md) and [repository guidance](AGENTS.md) first.

## Licence

GitKitten is available under the [MIT licence](LICENSE).
