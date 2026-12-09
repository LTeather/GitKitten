<p align="center">
  <img src="public/brand/gitkitten-app-icon.png" alt="GitKitten purple kitten logo" width="112">
</p>

<h1 align="center">GitKitten</h1>

<p align="center"><strong>Your repositories, clearly connected.</strong></p>

<p align="center">
  A local-first Git client for Windows, macOS and Linux.<br>
  A blend of GitHub Desktop's focused workflow and GitKraken's visual history.
</p>

<p align="center">
  <a href="https://github.com/LTeather/GitKitten/releases">Download</a> ·
  <a href="docs/workflows.md">User guide</a> ·
  <a href="docs/development.md">Build from source</a> ·
  <a href="https://github.com/LTeather/GitKitten/issues">Report an issue</a>
</p>

![GitKitten workspace with a colourful commit graph, branches and file selection](docs/images/workspace.png)

_Sample data in Dark mode with the Default accent._

## What you can do

- **See the whole story:** a visual commit graph, branch comparisons, history search, file history and blame.
- **Commit exactly what you mean:** choose files, hunks or lines, review split and image diffs, and keep unfinished messages across restarts.
- **Work with branches:** merge, rebase, cherry-pick and edit history, with guarded undo and a three-way conflict editor.
- **Stay on GitHub:** create and review pull requests, follow conversations and checks, manage issues and run Actions workflows, with an inbox of what needs you. GitHub Enterprise Server is supported.
- **Keep work organized:** owner-grouped repositories, workspaces, pins, a command palette and branch cleanup, plus stashes, tags, worktrees, submodules and Git LFS tools.

Uses your installed Git, SSH agent and credential helper. Transfer progress,
notifications, editor integration and customizable appearance keep everyday work close by.

## Screenshots

**Choose exactly what goes into a commit.**

![Split diff with syntax highlighting and line and hunk checkboxes](docs/images/split-diff.png)

**Resolve conflicts with a three-way view and editable result.**

![Three-way merge editor with base, current, incoming and resolved panes](docs/images/merge-editor.png)

**Follow conversations, review decisions and checks alongside Issues and Actions.**

![GitHub pull request with reviewer approval, formatted conversation, CI checks and management controls](docs/images/pull-request.png)

## Get started

1. Download a build from [GitHub Releases](https://github.com/LTeather/GitKitten/releases): Windows x64 (`.exe`), macOS Apple Silicon (`.dmg`), or Linux x64 (`.AppImage`/`.deb`). Intel Mac support is paused.
   See the [installation notes](docs/workflows.md#installation) for platform setup.
2. Install Git, launch GitKitten and sign in with GitHub.
3. Open, clone or create a repository.

GitHub sign-in is currently required, including for local repositories. Once signed in,
you can start and work offline. GitKitten
is in active development; see the [user guide](docs/workflows.md) for workflows and
[current limits](docs/development.md#current-boundaries).

## Try it or contribute

[Build from source](docs/development.md#run-locally), or run `npm ci` and
`npm run dev` for an in-memory browser sandbox with sample repositories and no live
GitHub or filesystem access. Built with React, TypeScript, Rust and Tauri 2.

Bug reports and focused contributions are welcome. See the
[developer guide](docs/development.md) and [repository guidance](AGENTS.md).

## Licence

GitKitten is available under the [MIT licence](LICENSE).
