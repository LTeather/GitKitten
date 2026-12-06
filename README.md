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

- **Explore your history:** a visual commit graph, branch comparisons, full-history search, file history and blame.
- **Commit precisely:** select files, hunks or individual lines; review split diffs, syntax-highlighted source and image previews.
- **Manage branches:** merge, rebase, cherry-pick, amend, squash and reorder commits, with guarded undo and force push with lease.
- **Resolve conflicts:** compare base, current and incoming versions alongside an editable result, with synchronized scrolling and word highlights.
- **Work with GitHub:** clone and publish repositories, create and review pull requests, comment inline and merge, manage issues, and read or re-run Actions workflows. GitHub Enterprise Server is supported.
- **Keep projects organized:** workspaces, background fetches, stashes, tags, remotes, worktrees, submodules and Git LFS tools.
- **Investigate and recover:** bisect, patch import/export, an activity log and whole-file discards backed by the system Trash.

GitKitten uses your installed Git and existing SSH agent or credential helper.
Choose your editor, configure commit signing, and personalize Light/Dark mode and
accent colours.

## Screenshots

**Choose exactly what goes into a commit.**

![Split diff with syntax highlighting and line and hunk checkboxes](docs/images/split-diff.png)

**Resolve conflicts with a three-way view and editable result.**

![Three-way merge editor with base, current, incoming and resolved panes](docs/images/merge-editor.png)

**Review checks, comments and merge options in one workspace.**

![GitHub pull request with CI checks, review controls and merge options](docs/images/pull-request.png)

## Get started

1. Download a build from [GitHub Releases](https://github.com/LTeather/GitKitten/releases): Windows x64 (`.exe`), macOS Apple Silicon/Intel (`.dmg`), or Linux x64 (`.AppImage`/`.deb`).
   Builds are not yet publisher-signed. On Windows, choose **More info → Run anyway**
   if SmartScreen warns. On macOS, after the first blocked launch, choose **Open
   Anyway** in **System Settings → Privacy & Security**. On Linux, make the AppImage
   executable (`chmod +x`) before running it.
2. Install Git, launch GitKitten and sign in with GitHub.
3. Open, clone or create a repository.

GitHub sign-in is currently required, including for local repositories. GitKitten
is in active development; see the [user guide](docs/workflows.md) for workflows and
[current limits](docs/development.md#current-boundaries).

## Try it or contribute

[Build from source](docs/development.md#run-locally), or run `npm ci` and
`npm run dev` for an in-memory browser sandbox with sample repositories and no live
GitHub or filesystem access. Built with React, TypeScript, Rust and Tauri 2.

Bug reports and focused contributions are welcome. See the
[developer guide](docs/development.md) and [repository guidance](AGENTS.md).
