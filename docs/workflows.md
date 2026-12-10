# GitKitten user guide

[Public overview](../README.md) · [Developer guide](development.md) · [Screenshots](screenshots.md)

This guide explains how to do everyday work in the GitKitten desktop app. Each section
starts with the common task, then covers the details.

The browser sandbox (`npm run dev`) simulates these workflows with invented data. It
never touches real repositories or accounts. Its sample project has something to try for
each feature: changed text and image files, a stash, unpushed commits, branches to merge
(merging `feature/flight-board` into `main` stops with several kinds of conflict),
branches to clean up, a deleted branch's commit to recover, a linked worktree, a
submodule, and pull requests, issues, workflow runs, releases and security alerts.

![GitKitten workspace with changed files, the commit form and a labelled branch graph](images/workspace.png)

_Screenshots show invented sandbox data in Dark mode with the Default accent._

## Contents

- [Install GitKitten](#install-gitkitten)
- [Get around](#get-around)
- [Open and organize repositories](#open-and-organize-repositories)
- [Commit changes](#commit-changes)
- [History and branches](#history-and-branches)
- [Fetch, pull and push](#fetch-pull-and-push)
- [Rewrite and recover history](#rewrite-and-recover-history)
- [Resolve conflicts](#resolve-conflicts)
- [GitHub pull requests, issues and Actions](#github-pull-requests-issues-and-actions)
- [Worktrees, submodules and Git LFS](#worktrees-submodules-and-git-lfs)
- [Settings](#settings)
- [Keyboard shortcuts](#keyboard-shortcuts)

## Install GitKitten

1. Download the package for your platform from
   [GitHub Releases](https://github.com/LTeather/GitKitten/releases):
   - **Windows x64:** the `.exe` installer.
   - **macOS Apple Silicon:** the `.dmg`. Intel Macs are not supported at the moment.
   - **Linux x64:** the `.AppImage` or `.deb`.
2. Install [Git](https://git-scm.com/downloads) separately.
3. Launch GitKitten and sign in with GitHub. You need to sign in before opening any
   repository, including local ones.

On Linux:

- Make the AppImage executable before launching it, for example
  `chmod +x GitKitten.AppImage` with its actual filename.
- Install the DEB through your package manager.
- Sign-in needs a working Secret Service keyring, where GitKitten keeps your token.

Whether a package is signed or notarized by its publisher depends on the release; its
release notes say what to expect. To build a package yourself, see the
[developer guide](development.md#run-locally).

## Get around

| To…                                             | Do this                                                    |
| ----------------------------------------------- | ---------------------------------------------------------- |
| Find any action, branch or repository           | **Ctrl+K** (**⌘K**) opens the command palette              |
| Search the open diff, or history                | **Ctrl+F** (**⌘F**)                                        |
| Go back or forward through commits and files    | **Alt+←/→** (**⌥←/→**) or the mouse's back/forward buttons |
| Return to the previous repository               | **Ctrl+Tab** (also on macOS)                               |
| See pull requests, reviews and mentions for you | Click the bell beside your avatar                          |
| See every shortcut                              | **Ctrl+/** (**⌘/**)                                        |

The command palette offers only actions that are available right now, and their usual
confirmations still apply. **Previous repository** is in the palette too.

**Back and forward** return to the commits, diffs and blame views you looked at in this
repository, in the history view they were shown in. Views you passed for only a moment
are skipped, as are rewritten commits and files with no changes left. The list resets
when you open another repository.

### Inbox

The bell collects, across all your repositories:

- pull requests waiting for your review;
- your pull requests with failing checks or requested changes;
- critical and high security alerts in your five most recent repositories;
- issues and pull requests that mention you or are assigned to you.

Each item appears once, in its most pressing group. A dot marks unread items; opening
one marks it read, and **Mark all as read** clears the rest. Read state is kept on this
device. An item opens in GitKitten when its repository is among your recent ones,
otherwise on GitHub.

GitKitten asks GitHub for the inbox only when it starts, when you open the bell after
half a minute or more, when you return to the window after a few minutes, and when you
press refresh. It never polls on a timer.

### Pins

Pin repositories or branches to keep them at the top of their menus. To reorder pins,
drag them, press **Alt+↑/↓** (**⌥↑/↓**) on a focused row, or right-click and choose
**Move pin up** or **Move pin down**. Pins are kept on this device.

## Open and organize repositories

- **Open, clone or create** from the start screen or the **Current repository** menu.
  **New repository** asks for a name and folder, and can add a README, one of GitHub's
  `.gitignore` templates and a licence. Files already in the folder are kept, and the
  new ones wait in **Changes** for your first commit.
- **Drop a folder** from your file manager onto the window to open it.
- **Cloning** also downloads submodules. If one is unavailable, the clone still opens
  and a message says why; update it later from **Worktrees & submodules**.

### The repository menu

The three repositories you used last are listed under **Recent**. The others are
grouped by the GitHub organisation or account in their remote; ones without a GitHub
remote appear under **Other repositories**. The clone dialog groups GitHub repositories
by owner the same way, and its filter matches owner and repository names.

Arrows count the commits each repository has to pull and push, and a dot marks
uncommitted changes, including new files. Returning to the window checks again.

Right-click a repository to copy its path, open its folder, or **Remove from
GitKitten**. Removing takes it off the lists and out of workspaces; the folder stays.
If a folder has moved, opening it offers **Locate…**, which keeps its pins, workspaces
and unfinished commit message.

### Workspaces

**Workspaces…** in the repository menu groups repositories into named sets. While the
current repository is in a workspace, the menu lists that workspace first. The
Workspaces dialog can fetch every repository in a workspace; a failure is reported and
the rest are still fetched. Workspace fetches never change your working files.

### Open from a terminal or a link

Start GitKitten with a folder to open that repository. If GitKitten is already running,
its window comes to the front and opens the folder.

```powershell
# Windows, from the repository's folder (default install location)
& "$env:LOCALAPPDATA\GitKitten\gitkitten.exe" .
```

```sh
open -a GitKitten .   # macOS
gitkitten .           # Linux, DEB package
```

Installed packages also open links such as
`gitkitten://openRepo/https://github.com/OWNER/REPO`. On Windows and Linux, turn on
**Open GitHub Desktop links** under **Settings → GitHub account** to have GitHub's
**Open with GitHub Desktop** button open GitKitten instead. Starting GitHub Desktop can
take those links back.

A link opens your clone if it is among your recent repositories, and otherwise the
clone dialog. Links to a pull request show it; links to a branch ask before switching.

### Activity log and terminal

The account menu's **Activity log** lists your latest 200 Git operations, including
failures and hook output, 10 per page. Search or filter by repository, operation and
status. Background fetches are not listed. The list of operations is kept on this
device; their detailed output lasts only for the current session. **Clear activity**
empties it.

**Open terminal**, also in the account menu, opens your system terminal in the current
repository or worktree.

## Commit changes

1. Open the **Changes** tab. It lists changed files with their line counts; the header
   totals every changed file, even ones hidden by a filter or left out of the commit.
2. Click a file to see its diff. Tick the files you want to commit.
3. To commit part of a file, use the checkboxes beside each hunk or changed line, or
   drag down the gutter to pick several lines.
4. Write a summary and, if you like, a description and co-authors.
5. Click **Commit** (**Ctrl+Enter** / **⌘Enter**).

![Split diff showing file selection, changed-line checkboxes and before-and-after code](images/split-diff.png)

### How selection works

- The checkboxes choose working-tree content. They are independent of what another Git
  tool has staged, and staged content in unticked files is kept.
- New, deleted, renamed and binary files are committed whole.
- Unified and split views share one selection. The diff header's layout button keeps
  your choice for the next diff.
- **Hide whitespace** and the **Context** menu (3 lines, 20 lines or **Whole file**)
  change only what you see. Picking hunks or lines needs whitespace shown and 3 lines
  of context; switching back keeps your earlier picks. Whole-file views stay within the
  preview limit and at most 100,000 context lines.
- The buttons beside **Filter files** show the files as a flat list or in folders. In
  folders, a folder's checkbox includes or excludes everything under it, and its menu
  can discard or stash them. Click a folder, or press ← and →, to close and open it.

### Writing the message

- Type `#` to pick an issue or pull request, or `@` to pick a person. The co-authors
  field suggests the history's authors and the repository's people on GitHub.
- An icon in the summary field appears when the summary gets long.
- When most recent commits follow Conventional Commits, buttons for common types such
  as `feat` and `fix` appear while the summary has none. A scope is suggested when the
  chosen files share one used before.
- If Git's `commit.template` is set, a button inserts it, without its `#` comment lines.
- The signature button adds a `Signed-off-by` trailer to your commits in this
  repository. The shield skips the pre-commit and commit-msg hooks for one commit only.
- An unfinished message is kept for each repository, across restarts, until you commit
  it or sign out.

Before committing, GitKitten warns about large files not stored in Git LFS. If the
upstream has commits you do not have, a note above the commit button offers **Pull**.

### Amend or undo the last commit

The panel above the message shows your last commit with **Amend** and **Undo**. Amend
loads that commit into the form; cancel to return to your draft. Both work only on
commits you have not pushed.

### Read diffs

- **Ctrl+F** (**⌘F**) or the magnifying glass finds text in the open diff, ignoring
  case. **Enter** and **Shift+Enter** step through up to 5,000 matches, including ones
  scrolled out of view.
- **Alt+↓/↑** (**⌥↓/↑**) moves between changes, and **Alt+Shift+↓/↑** between files.
- Text size and line wrapping are in Settings. Diffs over 2,000 lines do not wrap, so
  they stay quick.
- Image diffs show both versions with their dimensions, file sizes and the difference
  in bytes and percent. Compare them **2-up** (side by side), with a **Swipe** divider
  you drag across the image, as an **Onion skin** that fades one into the other, or as a
  **Difference** where unchanged pixels turn black. The last mode you chose is kept.
- On Linux, file names that are not valid UTF-8 appear with escapes such as
  `caf\xE9.txt`. Git still gets the real name; copying the label does not change it.

### Discard, restore and apply patches

- **Right-click a file** to include or exclude it, stash or discard it, ignore it, see
  its history or blame, copy its path, reveal it or open it in your editor.
- **Right-click a changed line** to discard that line or hunk, or any line to open your
  editor there. In an older commit, the line may have moved since.
- **Discarding whole files** moves their current versions, untracked files included, to
  the Recycle Bin or Trash. Discarding lines or hunks is permanent.
- **In a past commit**, a file's menu offers **Restore this version…** or **Restore
  deleted file…**. The version you have now goes to the Recycle Bin or Trash, and the
  result appears in **Changes** to commit.
- **Apply patch…** in the **Repository** tab applies a pasted patch or a `.patch` /
  `.diff` file up to 5 MB to your working files, all or nothing.
- **Stashes** can be previewed before you apply, pop or drop them.

When GitKitten is closed while Git is working, it asks first: keep it open, close when
Git is done, or close anyway.

## History and branches

The graph shows every branch with coloured lanes, lane headers and reference labels.
Author nodes show avatars or initials. Older commits load as you scroll.

![Repository tab listing branches, remotes, tags and stashes, beside history filtered to one author](images/history.png)

### Search and filter history

- **Find a commit** (**Ctrl+F** with no diff open) marks matches in loaded history.
  **Enter** and **Shift+Enter**, or the arrows beside the count, go to the next and
  previous match; **Esc** clears the search.
- **Search all history** finds older commits by message, author or ID. Results marked
  **older** are not loaded yet; choosing one shows history from that commit.
- **Search file changes** finds commits that added or removed some text (`git log -S`).
- The **filter** button beside the search box shows **Author** and **Date** filters.
  Commits that do not match are dimmed, and **Search all history** applies the same
  filters. **Clear filters** removes them; they also reset when you open another
  repository.

### Repository insights

**Repository insights…** (in the **Repository** tab, the command palette or the macOS
**Repository** menu) summarises the commits loaded in History: commits per week for up
to a year, the weekdays and hours people commit at (in your time zone), and the
contributors, matched by email. Merge commits are not counted. **Load older commits**
reads more history, which the graph then shows too.

### Commit details

Select a commit to see its message, author and changed files.

- Its GitHub checks are summed up beside the author; click the summary to list them.
- GitHub's **Verified** badge shows when GitHub verified the signature. Otherwise a
  signed commit is checked with the keys on this device and shows **Signed**,
  **Expired key**, **Revoked key** or **Bad signature**. Hover the badge for the signer
  and key. A question mark means the tools or key needed to check it are missing.
- Right-click the author to open their GitHub profile or their commits here, or to copy
  their name, email or username.
- In **Blame**, right-click a line and choose **Blame before this change** to look
  further back; the arrow returns. Commits listed in a `.git-blame-ignore-revs` file at
  the top of the repository are skipped, and a note says so.
- File history follows renames from HEAD or the selected branch, using Git's rename
  detection.

### Branches

The **Repository** tab lists local branches, remotes, tags and stashes, and the
toolbar's branch picker searches branches. The picker groups the default branch, recent
branches and the rest, with their latest activity.

- **Switching branch** shows that branch's history. **All history** at the top of the
  local branches shows every branch again.
- **Pull request badge.** When the current branch has an open pull request, its number
  and check status appear beside the branch name. Click it to list the checks, re-run
  GitHub Actions checks (only the failed jobs, if any failed) or open the pull request.
- **Delete branch…** asks first and warns when the branch has commits not found on the
  current branch, the default branch or a remote. Tick the box to delete the remote
  copy too; it is off by default and never offered for the default branch. **Undo**
  restores only the local branch.
- **Hide in graph** on a branch label leaves that branch out of the history; remote
  branches also offer **Hide all of origin's branches**. The current branch always
  stays. The history heading counts hidden branches, and **Show all** brings them back.
  Hidden branches are kept on this device and change nothing in Git.

### Merge, rebase and cherry-pick

- **Right-click a branch** to compare it with the current branch, merge it, rebase onto
  it or create a branch from it. Comparison shows the branch's commits and changes
  since the merge base, as a pull request would.
- **Cherry-pick** a commit from its right-click menu. As in GitHub Desktop, a dialog
  lists your local branches: pick one, and GitKitten switches to it and applies the
  commit there. **New branch** beside the filter names a new branch instead, started
  from the default or the current branch. Switching branches needs your changes
  committed or stashed first. Undo moves the branch back to where it was.
- **Drag** a commit onto the current branch to cherry-pick it, or drag a branch to
  merge it. A commit can also go onto another local branch, in the **Repository** tab
  or on its label in the history; that opens the cherry-pick dialog with the branch
  chosen. While you drag, every place that takes it glows. GitKitten asks before any of
  these.
- **Pick several commits** with Ctrl-click (Cmd-click) or Shift-click, then right-click
  one to cherry-pick them all to a branch, oldest first, or drag any of them to take
  them all to a branch. From the keyboard:
  **Shift+↑/↓** extends the picks, **Space** adds or removes one, **Esc** clears them,
  and the Menu key or **Shift+F10** opens the actions.
- **Compare other things** directly, without a merge base: right-click a commit and
  choose **Compare with working files**, pick two commits and choose **Compare 2
  commits**, or right-click a tag and choose **Compare with** your current branch.
- **Copy as patch** puts a commit on the clipboard as a `git format-patch` patch.

**Merge preview.** After you pick a branch in the **Merge** dialog, a preview checks it
against your current commit and reports a clean merge or the conflicting files. It
updates when either branch moves. Uncommitted changes are not included. The preview
needs Git 2.38 or later. It may leave unreachable Git objects, but changes no branches,
files, staging or operation state. Finish any operation in progress first.

**Branch protection.** When GitHub reports protection rules, such as required pull
requests or status checks, GitKitten warns before you commit or push and offers to
create a branch instead. Rules are checked every five minutes and when you switch
branch. Offline, without permission, or on unpublished branches there may be no rules
to show, so no warning does not mean a branch is unprotected. GitHub always enforces
the real rules when you push.

### Clean up local branches

**Clean up branches…** lists local branches already merged into the default branch, or
whose upstream has gone.

- The default branch and branches checked out in any worktree are never listed.
- Branches with commits of their own, including squash-merged ones, start unticked.
  Check those carefully, especially when their upstream has gone.
- If a ticked branch has moved since the list opened, nothing is deleted and the list
  needs refreshing.
- Remote branches are left alone. **Undo** can restore deleted branches in this session.

## Fetch, pull and push

The sync button offers **Publish**, **Pull**, **Push** or **Fetch**, whichever fits the
branch. Its menu has the others.

- **Pull** fast-forwards when it can, and otherwise merges. If Git's `pull.rebase` is
  set, it rebases instead. **Pull (fast-forward only)** is in the sync menu.
- **Uncommitted changes in the way?** **Stash, pull and reapply** puts them aside, pulls
  and brings them back. If they conflict with the new commits, resolve the marked files
  in **Changes**; the stash is kept until you drop it.
- **Publishing** a repository with no remote creates it on GitHub, adds `origin` and
  pushes.
- **Force push** appears only when your branch has diverged from its upstream. It asks
  first, and uses a lease on the remote commit you were shown.

**Background fetches** update the open repository every five minutes and other recent
repositories every fifteen. They never change your working files.

**Progress and cancelling.** Clones, fetches, pulls and pushes show Git's current step
and its percentage. The **X** beside the sync button, or **Cancel clone**, stops them:

- A pull can be cancelled while it downloads, but not once it is merging or rebasing.
- A cancelled clone removes what it downloaded.
- Cancelling is not an undo: the server may already have received part or all of a
  push. Refresh before retrying. If the network part has already finished, GitKitten
  says it is too late and lets the local step complete.

**Remotes and tags.** Manage remotes, and push or delete tags, from their menus.
**Create tag…** makes a lightweight tag, or an annotated one when you add a message.
Annotated tags are signed when Git is set up to sign tags.

## Rewrite and recover history

### Edit commits

- **Amend** or **Undo** the last unpushed commit from the last-commit panel.
- **Right-click a commit** to edit its message, squash, fixup, reorder or drop commits,
  or reset to it while keeping your changes staged.
- **Add selected changes to this commit…** folds the changes you have ticked into an
  earlier unpushed commit. It and the commits after it are rewritten; working files and
  unticked changes stay as they are. If later commits changed the same lines, nothing
  happens and a message explains why. Commit hooks do not run.
- **Pushed commits** can be reworded or rewritten only after you tick **Rewrite pushed
  history** below the warning. This changes shared commit IDs and needs a force push
  with lease afterwards.
- Rebases keep merge commits. Plans that include merges keep their order.
- Squash, fixup, reorder and drop need a clean working tree.

### Undo an operation

After a merge, pull, cherry-pick, revert, rebase, rewrite, message edit, reset, adding
changes to a commit, or deleting branches or a tag, the history toolbar offers **Undo**
(**Ctrl+Z** / **⌘Z** outside text fields). It moves the branch back with
`git reset --keep`, so your working changes stay. It refuses once the result has been
pushed or the branch has moved on, and only the latest operation in this session can be
undone.

### Recover lost commits

**Recover lost commits…** in the **Repository** tab (and the command palette) lists
commits Git's reflog still remembers but no branch or tag reaches, newest first. Each
shows where it was last seen and what moved the branch away. Create a branch at one,
cherry-pick it onto the current branch, or copy its SHA. Git eventually expires these
entries, usually after 30 to 90 days.

### Find a regression with bisect

1. Right-click a commit you know is good and choose **Start bisect from here…**. The
   current commit counts as bad.
2. GitKitten checks out a commit in between. Test it, then mark it **Good**, **Bad** or
   **Skip**.
3. Repeat until the first bad commit is found, then **Finish bisect** to return to your
   branch.

## Resolve conflicts

When a merge, rebase, cherry-pick or revert stops on conflicts:

1. Open each conflicted file in **Changes**. It opens in the editor view you used last,
   starting with **Three-way view**.
2. Choose the current version, the incoming one or both, or edit the text yourself.
3. Remove every conflict marker, then **Save and mark resolved**.
4. When all files are resolved, continue the operation from the notice in **Changes**.
   Merges can also be aborted; rebases, cherry-picks and reverts can also skip a commit.

**Conflict choices** settles one conflict at a time. A line at the top says which side
is which: during a merge **Current** is your branch, but during a rebase it is the branch
you are rebasing onto and **Incoming** is your own commit. Step between conflicts with
the arrows, or give every remaining one the same side with **Current for the rest** or
**Incoming for the rest**. Each conflict offers **Use current**, **Use incoming**,
**Use both** (with **Put incoming first** to swap the order) and **Edit**, which opens a
box for that conflict alone. Hidden unchanged lines can be shown. **Use whole current
file** and **Use whole incoming file** replace the entire file, dropping even the
changes Git merged cleanly from the other side.

**Three-way view** shows Base, Current and Incoming side by side, with the editable
result underneath. All four panes have syntax highlighting and line numbers; large or
unrecognized files fall back to plain text.

![Three-way conflict editor comparing Base, Current and Incoming above an editable resolved result](images/merge-editor.png)

- **Colours** compare each side and the result with Base: green for additions, blue for
  changes, red for removed lines and amber for overlapping changes or unresolved
  conflicts. Gutter symbols and line counts go with the colours, and they update as you
  edit. Large comparisons may highlight broader ranges.
- **Previous/Next change** and **Previous/Next unresolved** move through the result.
- **Sync scrolling** keeps the four panes aligned through added and removed lines; turn
  it off to scroll them separately.
- **Word highlights** marks the changed words within lines. Very large comparisons fall
  back to whole-line highlights.

GitKitten refuses to save a file that changed on disk after you opened it, in both
views. Binary, symlinked or very large files offer whole-version choices or an external
merge tool.

Operations started in another tool are detected. Merges, rebases, cherry-picks and
reverts can be continued or aborted here; others, such as `git am`, must be finished in
that tool or a terminal.

## GitHub pull requests, issues and Actions

Open **Pull requests**, **View issues**, **View actions** or **View releases** from the
**Repository** tab. The GitHub panel has a tab for each. Lists are paginated, and every
change still needs the matching permission on GitHub; GitKitten reports GitHub's errors
rather than assuming a button means you have access.

### Pull requests

![Pull-request panel with reviewers, checks, conversation, review controls and merge actions](images/pull-request.png)

**Create** a pull request from a pushed branch.

- The repository's pull request template fills the description. With more than one,
  pick from the template menu.
- A branch named after an issue, such as `12-gate-b7-is-stuck`, links that issue: its
  title fills an empty title and `Closes #12` is added to the description. Remove the
  chip to unlink it.

**Find** pull requests by switching between open and closed, searching their text, or
showing only **Mine** or those needing a review from you or your team.

**Review** a pull request:

- Inspect its checks and file changes. Files load 100 at a time with **Load more files**.
- Tick **Viewed** to fold a file away. The marks are GitHub's own, so they match the
  website, and a file that changed after you viewed it says so.
- On a diff line, **Comment** posts straight away. **Add to review** keeps the comment
  on this device until you approve, comment or request changes, then sends them all
  together. Pending comments are removed if you sign out.
- **Suggest a change** in a line comment starts a suggestion from that line's text.
  Edit it to show what the line should become; GitHub shows it as a suggested change.
- **Resolve** folds a finished thread; open it to read it or choose **Unresolve**.

**Apply suggested changes.** When the pull request is open and its branch, or
`pr/NUMBER`, is checked out, each suggestion offers **Apply to working file**. The
change appears in **Changes** for your next commit. GitKitten applies it only when the
lines around it still match what the pull request shows; otherwise, apply it by hand.

**Merge** using any method the repository allows.

- Merges send the head commit you reviewed, so a branch that moved must be reviewed
  again.
- **Merge when ready** asks GitHub to merge once the required reviews and checks pass,
  for the head you reviewed. **Turn off auto-merge** cancels it.
- When the branch is behind its base, **Update branch** asks GitHub to merge the base
  into it. It sends the head you saw, so a branch that moved is left alone.
- After merging, **Finish up** switches to the target branch and pulls it. It can also
  delete the merged branch here and on GitHub, ticked by default for your own pull
  requests, but only if the branch is still at the merged commit. Commit or stash your
  changes first if it has to switch branches.

**Manage** an open pull request: edit its title and description, request or remove
reviewers, mark a draft ready or convert it back, or close it. Closed pull requests that
were not merged can be reopened, and closed or merged ones still take comments.
Checking out a pull request keeps any existing local `pr/NUMBER` branch.

**Conversation.** The review summary shows each reviewer's latest decision separately
from people still asked to review. General comments and reviews appear in time order;
line comments appear in the file's diff. Up to 1,000 items of each kind load. If a page
fails, what loaded stays visible and the list is marked incomplete. Open the pull
request on GitHub for anything beyond these limits.

**Comments and reactions.** Edit or delete your own comments from their heading;
review summaries can be edited but not deleted. Add an emoji reaction to a description
or comment, and click yours again to remove it. Both work in issues too.

**Formatting.** Descriptions and comments show their Markdown: tables, quotes,
highlighted code and task lists. Task lists are read-only. `#12` and `@name` link to
GitHub. Links to other sites show their address and ask before opening your browser.
Images appear as links and are not downloaded, and HTML is not embedded.

### Issues

- Switch between open and closed issues, search their text, or filter by label or
  assignee.
- Create an issue, starting from a template in `.github/ISSUE_TEMPLATE` if the
  repository has one. Comment, edit the title and description, set labels and
  assignees, close it as completed or not planned, or reopen it.
- **Create branch…** suggests a name from the issue, such as `12-gate-b7-is-stuck`.
- **Close with commit** adds `Closes #12` to your next commit's description. GitHub
  closes the issue when that commit reaches the default branch.

### Releases

The **Releases** tab lists releases with their notes and files.

- **New release** uses a tag GitHub already has, or creates one when you publish from a
  branch you choose. A tag that exists only on your computer must be pushed first.
- **Generate notes** lists the pull requests merged since the last release, or, when
  there are none, up to 300 commits since then.
- Save a draft to finish later. Only drafts can be deleted here, and files are added on
  GitHub.

### Security

The **Security** tab lists the repository's open Dependabot and code scanning alerts,
most severe first, with counts by severity. Open one to see the package and the version
that fixes it, or the rule and the line it found. Dismissing or fixing an alert happens
on GitHub or in the code; **Open on GitHub** goes there. When either kind is turned off,
not set up or hidden from your account, the tab says so instead. Only the first 100
alerts of each kind are listed.

### Actions

![Actions tab with a failed run expanded to show its jobs, the failed step and re-run buttons](images/actions.png)

The **Actions** tab lists workflow runs with their jobs and failed steps.

- **Live progress.** Runs, jobs and steps in progress show their time counting up.
  Unfinished runs refresh every ten seconds while the tab is open and the window is
  visible; leaving the tab stops it. Open a running job to follow its steps until its
  log is ready.
- **Logs.** Open a finished job's log, shown in the colours the tools printed. Long logs
  show their last 512 KB; open the run on GitHub for the rest.
- **Re-run** all jobs, the failed jobs or one failed job, or **cancel** a run in progress.
- **Run workflow** starts a workflow by hand: choose a branch and fill in its inputs.
  Only workflows with a `workflow_dispatch` trigger are offered, and GitHub needs the
  workflow on the default branch.

### Notifications

GitKitten can tell you about review requests, failed checks on your pull requests, and
workflow runs you started that pass or fail. Turn each on or off in **Settings →
Notifications**; **Show notifications** turns them all off.

- Notices appear inside the app when it is in front, and on your desktop otherwise.
  Desktop delivery also follows your system's notification settings.
- Desktop notifications cannot report a click, so returning to GitKitten within a minute
  of one opens what it was about. In-app notices close when clicked.
- GitKitten asks GitHub about once a minute, every 15 seconds while one of your runs is
  going, and every five minutes for up to ten recent repositories that are not open. It
  must be running to notify you.
- The first check only records what already exists, so you are not told about old
  activity. Bursts may be grouped, and a failed check is not reported again as a failed
  run.
- **Successful actions** and **Failed actions** choose which results you hear about. To
  silence one workflow, open any of its runs and choose **Mute workflow**; Settings
  lists muted workflows with **Unmute**. Mutes are kept on this device. **Failed
  checks** covers a pull request's checks as a whole, so it can still report a muted
  workflow's failure.

## Worktrees, submodules and Git LFS

**Worktrees & submodules** in the **Repository** tab manages linked checkouts.

- **Worktrees:** add, open or remove them.
- **Submodules:** see their status, open them, initialize or update one, or update all
  recursively to their recorded commits. Add one by URL into a new relative folder.
  Removing asks first, stages the change, and refuses if the checkout has modified or
  untracked files; its stored history is kept. Commit the resulting `.gitmodules` and
  submodule changes.
- **Git LFS** (installed separately): initialize it for this repository, see its
  tracking rules, track or untrack a pattern such as `*.psd`, or download LFS files.
  Commit `.gitattributes` to share the rules. Tracking a pattern does not convert files
  already committed; that needs a separate migration.

## Settings

Open **Settings** from the account menu.

**Appearance** saves as soon as you change it.

- **Theme** follows the system by default; choose Light or Dark to fix it.
- **Accent colour** is a preset or a custom hex colour.
- **Reduced motion** turns animations off. It follows the system until you change it.
- **Interface size** scales the window from 80% to 175%. **Ctrl+=**, **Ctrl+-** and
  **Ctrl+0** (**⌘** on macOS) zoom in, out and back to 100%.
- **Density: Compact** tightens rows, including the history graph's.
- **Diff text size** is Small (10 px), Default (11 px), Large (13 px) or Larger (15 px).
- **Wrap long lines** applies to diffs up to 2,000 lines; longer ones scroll sideways.
  Neither setting changes your commit selection.

**Git and tools** have their own **Save** buttons.

- **Git identity** sets the name and email on your commits in your global Git
  configuration. **Use GitHub details** fills in your GitHub name and no-reply address.
  A repository with its own name or email keeps it.
- **Editor:** Cursor, PhpStorm, Visual Studio Code, WebStorm, Windsurf, Zed, or a custom
  program given by its full path. JetBrains IDEs are found on the `PATH`, through
  Toolbox scripts or in their usual folders. Opening a diff line at its line number
  works with all of these and with common custom editors such as Sublime Text,
  Notepad++, Vim and other JetBrains IDEs; others open at the top of the file.
- **Commit signing** supports GPG, SSH and X.509. It changes your global Git
  configuration, so it also applies to commits made in a terminal. Keys stay in your
  existing signing tools.
- **Git executable** chooses which Git GitKitten runs.

**GitHub account.** To use GitHub Enterprise Server, sign out, then save the server's
HTTPS host and its public OAuth client ID (with device flow enabled), and sign in again.

Times under 24 hours old show as an age, such as **5 min ago**; older ones show a date.

## Keyboard shortcuts

Use **Ctrl** on Windows and Linux, or **⌘** on macOS, with these keys:

| Keys       | Action                                          |
| ---------- | ----------------------------------------------- |
| O          | Open repository                                 |
| R          | Refresh repository                              |
| K          | Command palette                                 |
| F          | Find in the open diff, or in history            |
| Enter      | Submit commit or dialog form                    |
| B          | Switch branch                                   |
| Shift+N    | New branch                                      |
| P          | Push/publish branch                             |
| Shift+P    | Pull                                            |
| Z          | Undo last operation outside text fields         |
| 1, 2, 3    | Show changes, history or repository             |
| 4, 5, 6, 7 | Show pull requests, issues, actions or releases |
| =, -, 0    | Zoom in, zoom out, actual size                  |
| /          | Show keyboard shortcuts                         |

With **Alt** (**⌥** on macOS):

- **↓ / ↑** move to the next or previous change in a diff; add **Shift** for files.
- **← / →** go back and forward through commits and files you viewed. On macOS, so do
  **⌘[** and **⌘]**.

**Ctrl+Tab** returns to the previous repository on every system.

On macOS these actions, plus others such as **New Repository…** (⌘N), **Clone
Repository…** (⇧⌘O), **Fetch** (⇧⌘T) and **Show in Finder** (⇧⌘F), are also in the menu
bar. Items that do not apply right now are greyed out.

Repository shortcuts need an open repository and do not run behind dialogs or menus.
Arrow keys move through focused history rows and menus. Recent repositories, layout and
each repository's view are remembered, and an existing session can reopen your last
repository at launch.

For preview sizes, Git version requirements and other limits, see
[current limits](development.md#current-limits). Credentials, signing, opening files
and terminals, and installing updates need the desktop app; the browser sandbox only
simulates them.
