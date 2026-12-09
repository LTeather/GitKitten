# Everyday workflows

[Public overview](../README.md) · [Developer guide](development.md) · [Screenshots](screenshots.md)

GitKitten blends GitHub Desktop's focus on reviewing changes with GitKraken's
visual history and branch exploration. These workflows describe the desktop app.
The browser sandbox simulates repository and GitHub actions with invented data;
it does not access real repositories or accounts.

![GitKitten workspace with changed files, the commit form and a labelled branch graph](images/workspace.png)

_Screenshots use invented sandbox data in Dark mode with the Default accent._

## Find a workflow

[Install](#installation) · [Commit changes](#review-and-commit) ·
[History and branches](#history-branches-and-sync) · [Sync](#fetch-pull-and-push) ·
[Resolve conflicts](#resolve-conflicts) · [GitHub](#github-pull-requests-issues-and-actions) ·
[Projects](#projects-and-activity) · [Settings](#settings-and-shortcuts)

## Quick navigation

Press **Ctrl+K** (**⌘K** on macOS) to search commands, branches and repositories.
Only available commands are offered; their usual confirmations and permissions
still apply. Pin frequently used repositories or branches to keep them near the
top of their menus. Drag pinned rows in those menus to reorder them, press
**Alt+Up/Down** (**⌥↑/↓**) on a focused one, or right-click and choose **Move pin up**
or **Move pin down**. Pins and their order are remembered on this device.

**Ctrl+F / ⌘F** searches the open diff, or history when no diff is open. Diff find
is literal and case-insensitive, steps through up to 5,000 matches, and reaches
lines outside the visible viewport. Change/file navigation shortcuts are listed
in the app's keyboard help.

**Alt+← / Alt+→** (⌥ on macOS), or a mouse's back and forward buttons, return to the
commits, diffs and blame views you looked at in this repository, in the history they
were shown in. Ones you only passed for a moment are left out, as are commits that were
rewritten and files with no changes left. The list lasts until you open another
repository. On macOS the native menu bar offers the same commands.

**Ctrl+Tab** (also **⌃Tab** on macOS) goes back to the repository you had open before,
so pressing it again returns. The palette offers it as **Previous repository**.

The bell left of your avatar is your inbox: pull requests waiting for your review, your
pull requests with failing checks or requested changes, and issues or pull requests that
mention you or are assigned to you, across all your repositories. Each appears once, in
its most pressing group. A dot on the bell and beside an item means you have not read it
yet; opening an item marks it read, and **Mark all as read** clears the rest. What you
have read is remembered on this device. GitKitten asks GitHub when it starts, when you
open the bell after half a minute or more, when you come back to the window after a few
minutes, and when you press refresh, never on a timer. Opening an item shows it in
GitKitten when the repository is among your recent ones, otherwise on GitHub.

## Installation

Download the package for your platform from
[GitHub Releases](https://github.com/LTeather/GitKitten/releases): the Windows x64
installer, the Apple Silicon DMG, or Linux x64 AppImage/DEB. Intel Mac support is paused. Install
Git separately, then launch GitKitten and sign in with GitHub before opening a
repository. Linux sign-in also requires a working Secret Service/keyring.

On Linux, mark the downloaded AppImage executable before launching it, for example
`chmod +x GitKitten.AppImage` using its actual filename. DEB users install the
package through their package manager. Publisher signing/notarization depends on
the release configuration; check its release notes for platform installation
details. Updater signatures are separate from operating-system publisher signing.
For native prerequisites or a package built on your machine, use the
[developer guide](development.md#run-locally).

## Review and commit

Open a repository after signing in, or choose **New repository**, also in the
repository menu, to start one. Pick a name and folder, and add a README, one of
GitHub's `.gitignore` templates and a licence if you want them. Files already in the
folder are kept, and the new ones wait in Changes for your first commit.

The **Changes** tab lists modified files with status icons and line counts.
Its header totals additions and deletions across all changed files, including
files hidden by a filter or left out of the commit. Filter paths, click a file to preview it, and tick
the files you want in the commit. Use the diff's hunk or changed-line checkboxes
to choose smaller changes, or drag down the gutter to select several lines.
Unified and split views share the selection, and the diff header's button keeps the
layout you chose for the next diff.

![Split diff showing file selection, changed-line checkboxes and before-and-after code](images/split-diff.png)

Use **Hide whitespace** to focus on substantive changes, or choose 20 lines or
**Whole file** from **Context**. Individual commit/discard controls are available
with whitespace visible and 3 lines of context. Changing the display preserves
your existing selections. Whole-file previews remain bounded by the preview limit
and at most 100,000 context lines.

### Choose and submit changes

These checkboxes select working-tree content, independently of what another Git
tool has staged. Unchecked files' staged content is preserved. New, deleted,
renamed and binary files are committed whole. Enter a summary and optional
description/co-authors, then commit. Click the co-authors field or type a name to
choose from the history's authors and the repository's people on GitHub. GitKitten warns before committing large files
not stored in Git LFS. An unfinished message is kept on this device for each
repository, also after a restart, until you commit it or sign out.

The buttons beside **Filter files** show changed files as a list of paths or in their
folders; GitKitten remembers your choice on this device. In folders, a folder's checkbox
includes or excludes every file under it, and its menu can discard or stash them. Click
a folder, or press ← and →, to close and open it. A filter opens every folder holding a
match.

The last-commit panel shows the subject first, with its time, **Amend** and **Undo**
below. Amend loads that commit into the composer; cancel to return to your new draft.

Type `#` in a message or comment to pick an open issue or pull request, or `@` to pick
a person. An icon in the summary field appears when the summary gets long. The shield
under the description skips the repository's pre-commit and commit-msg hooks, for one
commit only.

When most recent commits follow Conventional Commits, buttons for the commonest types,
such as `feat` or `fix`, appear while the summary has none; a scope is suggested when
the chosen files share one used before. If Git's `commit.template` is set, a button
inserts it into the description, without its `#` comment lines. The signature button
adds a `Signed-off-by` trailer to your commits in this repository; the choice is
remembered on this device.

When the branch's upstream has commits you do not have, a note above the commit button
says how many, with **Pull** to bring them in before committing.

Closing GitKitten while Git is working asks first: keep it open, close it when Git is
done, or close it anyway.

### Read diffs

Ctrl+F (⌘F) or the magnifying glass finds text in the open diff, ignoring case;
Enter and Shift+Enter step through the matches. Alt+↓/↑ (⌥) moves between the
changes of a diff and Alt+Shift+↓/↑ between files. Text size and line wrapping are
in Settings; diffs of more than 2,000 lines do not wrap, so that they stay quick.

An image diff shows both versions with their dimensions and file size, and the size
difference in bytes and percent.

On Linux, filenames containing invalid UTF-8 bytes appear as escapes such as
`caf\xE9.txt`; the app retains the original name for Git operations. Copying a
display label does not turn those escapes into a different actual filename.

### Restore, discard and apply patches

Right-click files to include/exclude, stash, discard, add ignore rules, inspect
history or blame, copy paths, reveal in the file manager or open in an editor.
Files in a past commit have a menu too. **Restore this version…** puts the file back as
it was then, and **Restore deleted file…** brings back one the commit deleted. The
version you have now goes to the Recycle Bin or Trash, and the result appears in
**Changes** for you to commit.

Right-click the author in the commit details to open their GitHub profile or their
commits in this repository, or to copy their name, email or username.

In **Blame**, right-click a line and choose **Blame before this change** to see who
changed it earlier; the arrow goes back. If the repository has a
`.git-blame-ignore-revs` file in its top folder, blame skips the commits listed there,
such as bulk reformatting, and says so above the file.

Right-click a line in a diff to open your editor there, or a changed line to discard
that line or hunk. In an older commit's diff, the line may have moved since. Discarding whole files
moves their current versions, untracked files included, to the Recycle Bin or
Trash so they can be recovered; discarding lines or hunks is permanent. Preview
stashes before applying, popping or dropping them. **Apply patch…** under
**Repository** applies a pasted patch, or a `.patch`/`.diff` file you choose (up to
5 MB), to your working files, all or nothing.

## History, branches and sync

The graph shows reference labels, parent connections and author avatars/initials.
Search highlights loaded history; use **Search all history** to find older commits
by message, author or ID, or **Search changes** to find commits that added or
removed some text in a file (`git log -S`).
Select a commit for details and changed files. Its GitHub checks are summed up beside
the author; click the summary to list them. Switch to **Repository** for local branches,
remotes, tags and stashes, or use the toolbar's searchable branch picker.

The branch picker groups the default branch, recent branches and other branches,
and shows their latest activity. Switching branch shows that branch's history, and
starting a merge from the **Merge** dialog shows the current branch's; **All history**
at the top of the local branches shows every branch again. Older commits load as you scroll. Pin a branch from its row or its menu to keep it at
the top. The graph's coloured lane headers and reference
labels help trace branches through merges; author nodes use avatars or initials.

When the current branch has an open pull request, its number and the state of its checks
appear beside the branch name. Click it to list the checks, re-run the GitHub Actions
ones (only the failed jobs, if any failed) or open the pull request.

**Delete branch…** in a local branch's menu asks first, and warns when its commits were
not found on the current branch, the default branch or a remote copy. If the branch
also exists on a remote, tick the box to delete it there too; this is off by default and
never offered for the default branch. **Undo** brings back only the local branch.

Right-click a branch label and choose **Hide in graph** to leave that branch out of the
history; remote branches also offer **Hide all of origin's branches**. The current
branch always stays. The history heading counts hidden branches, and **Show all** brings
them back. Hidden branches are remembered on this device for each repository and change
nothing in Git.

### Compare and select commits

Right-click a branch to compare it with the current branch, merge, rebase or
create a branch from it. Comparison shows the branch's commits and changes since
the merge base. Drag a commit onto the current branch to cherry-pick, or drag a
branch to merge; the app asks before running either action. Ctrl-click (Cmd-click
on macOS) or Shift-click commits to pick several, then right-click one of them to
cherry-pick them all, oldest first. From the keyboard, Shift+↑/↓ extends the picks,
Space adds or removes the selected commit, Esc clears them, and the Menu key or
Shift+F10 opens the actions. **Copy as patch** puts a commit on the
clipboard as a `git format-patch` patch.

To compare other things, right-click a commit and choose **Compare with working files**,
pick two commits and choose **Compare 2 commits**, or right-click a tag and choose
**Compare with** your current branch. These compare the two directly rather than from a
merge base; changing nothing.

File history follows renames from HEAD or the selected branch, using Git's rename
detection. After you pick a branch in the **Merge** dialog, a preview above the
merge button checks it against your current committed tip and reports either a
clean merge or the conflicting files. It rechecks when either tip changes. Local
edits are excluded. This preview
needs Git 2.38+ and may create unreachable Git objects, but does not change refs,
working files, the index or operation state. Finish active operations first.

When GitHub reports branch protection, GitKitten warns before a commit or push
and offers to create a branch. It shows available rules such as required pull
requests and status checks. Policy checks refresh every five minutes and on branch
changes. Offline, inaccessible or unpublished branches may have no policy available;
the absence of a warning does not establish that a branch is unprotected. GitHub
always enforces the actual rules and permissions when publishing.

## Fetch, pull and push

The sync control offers publish, pull, push or fetch according to branch state.
Pull fast-forwards when possible, otherwise merges; Git's `pull.rebase` setting
selects rebase instead. Fast-forward-only pull remains in the sync menu.
When uncommitted changes block a pull, **Stash, pull and reapply** puts them aside,
pulls and brings them back. If they conflict with the new commits, resolve the marked
files in **Changes**; the stash is kept until you drop it.

Background fetches refresh the open repository every five minutes and other
recent projects every fifteen minutes without pulling into working files.

In the repository menu and on the start screen, arrows count commits to pull and push,
and a dot marks repositories with uncommitted changes, new files included. Coming back
to the window looks for such changes again.

Clones, fetches, pulls and pushes show Git's current step and percentage. The **X**
beside the sync button, or **Cancel clone** in the clone dialog, stops them. A pull
can be cancelled while it downloads, but not once it has started merging or rebasing.
A cancelled clone removes what it downloaded. If you cancel a push right at the end,
GitHub may already have accepted it; fetch to see.

Cloning also downloads the repository's submodules. If one is unavailable, the clone
still opens and a message says why; update it later from the linked-repository dialog.

A repository without a remote can be published by creating it on GitHub, adding
`origin` and pushing. Manage remotes and push/delete tags through their menus.
**Create tag…** makes a lightweight tag, or an annotated one when you add a message;
annotated tags are signed when Git is configured to sign tags.
Force push is available only when a branch has diverged from its upstream, after
confirmation, with a lease tied to the remote commit shown to you.

Cancelling is not an undo: a server may already have received some or all of a push.
Refresh the repository before deciding what to retry. If cancellation arrives after
the network phase has settled, GitKitten reports that it is too late and lets the
local operation finish.

### Clean up local branches

**Clean up branches…** lists local branches already merged into the default branch
or whose upstream has disappeared. Review each selection, particularly any unique
commits on a branch with a gone upstream. The default branch and branches checked
out in any worktree are excluded. If a selected branch moved since the list was
opened, deletion is refused and the list needs refreshing. Branches with unique
commits, including squash-merged branches, start unticked. Remote branches are left
alone; **Undo** can restore a deletion in the current session.

## Edit history

Amend or undo the unpushed tip, edit an unpushed commit's message, or reset to an
earlier commit while keeping changes staged. The commit menu also offers message
editing, squash, fixup, reorder and drop. Rewording or rewriting pushed history
requires checking **Rewrite pushed history** after reviewing the warning; it changes
shared commit IDs and needs a later force push with lease. Amend, undo and reset
retain their unpushed-history guards.

To fix an earlier unpushed commit, tick the changes in **Changes**, right-click the
commit and choose **Add selected changes to this commit…**. That commit and those after
it are replaced; working files and unticked changes stay as they are. If later commits
changed the same lines, nothing happens and a message says so. Commit hooks do not run.

Rebase preserves merges; plans containing
merges keep their order and the merge commits themselves are retained.

After a merge, pull, cherry-pick, revert, rebase, rewrite, message edit, reset,
adding changes to a commit, or deleting branches or a tag, the history toolbar offers **Undo** (also Ctrl+Z / Cmd+Z
outside text fields). It moves the branch back with `git reset --keep`, so working
changes are kept, and it refuses once the result has been pushed or the branch has
moved on. Only the latest operation of the current session can be undone.

For anything older, **Recover lost commits…** in the sidebar (also in the command
palette) lists commits that Git's reflog still remembers but no branch or tag reaches,
newest first, with where each was last seen and what moved the branch away. Create a
branch at one, cherry-pick it onto the current branch or copy its SHA. Git expires
these reflog entries eventually, usually after 30 to 90 days.

### Find a regression with bisect

To find the commit that introduced a problem, right-click a commit known to be good
and choose **Start bisect from here…**; the current commit is treated as bad.
GitKitten checks out commits in between; test each and mark it **Good**, **Bad** or
**Skip** until the first bad commit is found, then **Finish bisect** to return to
your branch.

## Resolve conflicts

When an operation stops on conflicts, open each conflicted file, choose current,
incoming or both, or edit the text manually. Save and mark it resolved, then
continue the operation. Changes on disk since opening block a stale save. Binary,
symlinked or oversized files use whole-version choices or an external merge tool.
Merge can be continued/aborted; rebase, cherry-pick and revert also support skip.
Choose **Three-way view** to inspect the base, current and incoming file versions
and edit the resolved result underneath. All four panes use syntax highlighting
and line numbers; large or unrecognized files fall back to plain text. Remove all
conflict markers before saving.
Highlights compare each side and the result with Base: green additions, blue
modifications, red removed base lines, and amber overlapping changes or unresolved
conflict blocks. Gutter symbols and line counts accompany the colours. Highlights
update as you edit the result. Large comparisons may highlight broader change ranges.
The same stale-file checks apply to both editor views.

![Three-way conflict editor comparing Base, Current and Incoming above an editable resolved result](images/merge-editor.png)

Use **Previous/Next change** or **Previous/Next unresolved** to cycle through the
result. **Sync scrolling** aligns the four panes through additions and deletions;
turn it off to inspect panes independently. **Word highlights** adds emphasis
within changed lines while retaining syntax colours. Expensive word comparisons
fall back to line highlights.

## GitHub pull requests, issues and Actions

Open **Pull requests**, **View issues** or **View actions** from **Repository**.
Switch between the four tabs in the GitHub panel. Find repositories in the
repository picker or clone dialog.

### Pull requests

Create a PR from a pushed branch, inspect CI checks and file patches, add inline comments/replies,
approve, comment or request changes, and merge using an allowed method. Merge
requests include the reviewed head SHA so a moved branch must be reviewed again.
Checking out a PR preserves an existing local `pr/NUMBER` branch.

When creating a PR, the repository's pull request template fills the description. With
more than one, pick it from the template menu. A branch named after an issue, such as
`12-gate-b7-is-stuck`, links that open issue: its title is used when the title is empty
and `Closes #12` is added to the description. Remove the chip to unlink it.

When an open PR's branch is behind its base, the PR says by how many commits and offers
**Update branch**, which asks GitHub to merge the base into it. It sends the head you saw,
so a branch that moved in the meantime is not updated.

Tick **Viewed** beside a file to fold it away; the Files heading counts how many you
have viewed. The marks are GitHub's own, so they match the website, and a file that
changed after you viewed it says so. When reviews or checks are all that stand in the
way and the repository allows it, **Merge when ready** asks GitHub to merge with the
chosen method once they pass, for the head you reviewed. **Turn off auto-merge** cancels it.

![Pull-request panel with reviewers, checks, conversation, review controls and merge actions](images/pull-request.png)

After a merge, **Finish up** switches to the branch it went into and pulls it. It can
also delete the merged branch, here and on GitHub, which is ticked for your own pull
requests. Only a branch still at the merged commit is deleted. Commit or stash your changes first if it has to switch branches.

Switch the list between open and closed pull requests, search their text, or show only
**Mine** or those that need your review, yours or your team's. Found pull requests show
their checks once opened. In an open one, edit the
title and description, request or remove reviewers, mark a draft as ready or convert
it back, or close it without merging. A closed pull request that was not merged can
be reopened. Closed and merged pull requests still take comments.

The review summary shows each reviewer's latest decision separately from people
still asked to review. The conversation combines general comments and reviews in
time order; inline comments appear in the file's diff. Up to 1,000 items of each
kind load automatically. If a page fails, loaded messages remain visible and the
list is marked incomplete. Files load 100 at a time with **Load more files**. Open
the PR on GitHub for content beyond these limits.

On a diff line, **Comment** posts straight away and **Add to review** keeps the comment
until you approve, comment or request changes, then sends them all together. Pending
comments stay on this device until sent, removed or you sign out. **Resolve** folds a
finished thread; open it to read it or choose **Unresolve**.

Edit or delete your own comments with the buttons in their heading. Review summaries can
be edited but not deleted. Add an emoji reaction to descriptions and comments, and click
yours again to take it back. Both also work in issues.

Descriptions and comments show their Markdown formatting. `#12` and `@name` link to
GitHub. Links to other sites show their address and ask before opening your browser.
Images appear as links and are not downloaded.

Markdown tables, read-only task lists, quotes and highlighted code blocks are
supported. A checked task in a PR description is a display of its Markdown, not a
control that updates GitHub. HTML and remote images are not embedded.

### Issues

The **Issues** tab lists open or closed issues. Search their text, or filter by label
or assignee. Open an issue to set its labels and assign people. New issues can start from
the repository's issue templates in `.github/ISSUE_TEMPLATE`. Create one, comment, close it as
completed or not planned, or reopen it. Its title and description can be edited. **Create branch…** suggests a name from the
issue, such as `12-gate-b7-is-stuck`. **Close with commit** adds `Closes #12` to the
next commit's description; GitHub closes the issue when that commit reaches the
default branch.

### Releases

The **Releases** tab lists releases with their notes and files. **New release** takes a tag
GitHub already has, or creates one from a branch you choose when you publish. A tag that is
only on your computer must be pushed first. **Generate notes** lists the merged pull
requests since the last release or, when none were merged, up to 300 commits since then. Save a draft to finish later; only drafts can be deleted here, and files are
added on GitHub.

### Actions

**Run workflow** in the **Actions** tab starts a workflow by hand. Choose a branch and
fill in the workflow's inputs. Only workflows with a `workflow_dispatch` trigger are
offered, and GitHub also needs the workflow on the default branch.

The **Actions** tab lists workflow runs with their jobs and failed steps. Open a
finished job's log, re-run all jobs, the failed jobs or one failed job, or cancel a
run in progress. Unfinished runs update by themselves while the tab is open. Long
logs show their last 512 KB; open the run on GitHub for the rest.

Run polling checks every ten seconds while the page is visible and stops when
you leave the Actions tab. Issue/run/job lists are paginated. Writes still require
the appropriate repository permissions; the app reports GitHub errors rather than
assuming that a visible action grants access.

## Worktrees, submodules and Git LFS

The linked-repository dialog lists worktrees, supports adding/opening/removing
them, shows submodule status and opens, initializes or updates individual submodules
or updates all recursively to recorded commits. Add a submodule by URL and a new
relative folder. Removal asks for confirmation, stages the change and refuses
modified or untracked files in the checkout; stored module history remains available.
Commit the resulting .gitmodules and submodule changes.

When Git LFS is installed, initialize it for this repository, inspect its tracking
rules, track/untrack a pattern such as `*.psd`, or download its files. Commit
.gitattributes to share the rules. Existing committed files need a separate
migration; tracking a pattern does not rewrite history. GitKitten does not install
the Git LFS executable.

## Projects and activity

Switch repositories from the **Current repository** menu, where a pin keeps one at
the top and the three you last used are listed under **Recent**. The others are grouped by the organisation or personal account in their
GitHub remote; those without a recognised GitHub remote appear under **Other repositories**.
The clone dialog also groups available GitHub repositories by owner, and its filter
matches both owner and repository names. Right-click a local repository to copy its path, open its folder or choose **Remove from
GitKitten**, which takes it off the lists and out of workspaces without deleting its folder.
If a repository's folder has moved, opening it offers **Locate…**, which keeps its pins,
workspaces and unfinished commit message. Ctrl+K (⌘K) opens the command palette, which finds actions, branches and
repositories as you type. **Workspaces…** in that
menu groups recent repositories into named local workspaces. When the current
repository belongs to a workspace, the menu lists that workspace's repositories
first, then the other recent repositories. Fetch all of a workspace's repositories
from the Workspaces dialog. Workspace fetch updates remote
references and never pulls working files. A failed fetch is reported and the
remaining repositories are still fetched.

The account menu's **Activity log** shows the latest 200 user Git operations, including
failed operations and hook output, with 10 entries per page. Search operations or
repository paths, or filter by repository, operation and status. Background fetches
are excluded. Operation metadata persists on this device; detailed output stays in
memory for the current session. Clear the log from its dialog.
**Open terminal**, also in the account menu, launches an external terminal in the current repository or worktree.
In the browser sandbox this action is simulated and never launches a real program.

## Open from a terminal or a link

Drop a folder from your file manager onto the window to open it, or start GitKitten
with a folder to open that repository. If GitKitten is already
running, its window comes to the front and opens the folder.

```powershell
# Windows, from the repository's folder (default install location)
& "$env:LOCALAPPDATA\GitKitten\gitkitten.exe" .
```

```sh
open -a GitKitten .   # macOS
gitkitten .           # Linux, DEB package
```

On Windows and Linux, turn on **Open GitHub Desktop links** in Settings under **GitHub
account** to have GitHub's **Open with GitHub Desktop** open GitKitten. Starting GitHub
Desktop can take the links back. On every platform, installed packages also open links
such as `gitkitten://openRepo/https://github.com/OWNER/REPO`.

A link opens your clone if it is among your recent repositories, and otherwise the
clone dialog. Links to a pull request show it. Links to a branch ask before switching.

## Settings and shortcuts

Diff text sizes are Small (10 px), Default (11 px), Large (13 px) and Larger
(15 px). **Wrap long lines** applies to previews up to 2,000 lines; larger diffs
retain horizontal scrolling. Changing display settings preserves commit selections.

Recent activity under 24 hours is shown as an age, such as **5 min ago** or
**2 hours ago**; older entries use dates. The label reflects the time when the
view is rendered.

Open Settings from the account menu. Appearance follows the system by default;
choose Light or Dark and an accent preset or custom hex colour. **Reduced motion**
turns animations off; it follows the system until you change it. **Interface size**
scales the whole window from 80% to 175%; **Ctrl+=**, **Ctrl+-** and **Ctrl+0** (⌘ on
macOS) step it up, down and back to 100%. **Density** set to Compact tightens rows,
including the history graph's. **Diff text size** and
**Wrap long lines** change how diffs read. Appearance saves immediately. Git executable, external editor, GitHub server and signing have their
own controls and save actions.

**Notifications** has switches for review requests, failed checks on your pull
requests, and workflow runs you started that succeed or fail. They appear in the app
when it is in front and on your desktop otherwise. GitKitten asks GitHub about once a
minute, every 15 seconds while one of your runs is under way, and every five minutes
for recent projects that are not open. It must be running to notify you. Desktop
notifications cannot report a click, so coming back to GitKitten within a minute of one
opens what it was about: the pull request, or the workflow run in **Actions**. In-app
notices close when clicked.

Under **Finished actions**, **Successful actions** and **Failed actions** choose which
results you hear about. To silence one workflow in one repository, open any of its runs
in the **Actions** tab and choose **Mute workflow**. Settings lists muted workflows, and
**Unmute** brings them back. Mutes are kept on this device and change nothing on GitHub.
**Failed checks** covers a pull request's checks as a whole, so it can still report one
whose muted workflow failed.

The master **Show notifications** switch disables all three kinds. The first check
records existing items without notifying you about old activity; bursts may be
grouped, and a failed PR check is not repeated as another failed-run alert. Workflow
tracking follows up to ten recent projects. These are periodic checks rather than
instant push delivery; desktop delivery also follows your operating system's
notification settings.

**Git identity** sets the name and email on your commits in the **global Git
configuration**. **Use GitHub details** fills in your GitHub name and no-reply address.
A repository with its own name or email keeps it.

Choose Cursor, PhpStorm, Visual Studio Code, WebStorm, Windsurf, Zed or an absolute
custom editor program. JetBrains IDEs are found on the `PATH`, through Toolbox scripts or
in their usual install folders. Opening a diff line works with all of these and with
common custom editors such as Sublime Text, Notepad++, Vim and other JetBrains IDEs;
others open at the top of the file.
Commit signing changes **global Git configuration**, including commits made in a
terminal, and supports GPG, SSH and X.509. Keys remain in the existing signing tools.
To change to GitHub Enterprise Server, sign out first and save the HTTPS host and
that server's public OAuth client ID with device flow enabled, then sign in again.

Use **Ctrl** on Windows/Linux or **⌘** on macOS with these keys:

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

With **Alt** (⌥ on macOS), ↓ and ↑ move to the next or previous change in a diff, and
Shift+↓ and Shift+↑ to the next or previous file. ← and → go back and forward through
the commits and files you looked at; on macOS, so do ⌘[ and ⌘]. **Ctrl+Tab** returns to the
previous repository on every system.

On macOS these actions, and others such as **New Repository…** (⌘N), **Clone
Repository…** (⇧⌘O), **Fetch** (⇧⌘T) and **Show in Finder** (⇧⌘F), are also in the
menu bar. Items that do not apply at the moment are greyed out.

Repository shortcuts need an open repository. Global repository actions do not
run behind dialogs or context menus. Arrow keys navigate focused history and
menus. Recent repositories, layout and per-repository views are remembered; an
existing account session can reopen the last repository on launch.

For preview sizes, Git version requirements and supported operations, see the
[current boundaries](development.md#current-boundaries). Native credentials,
signing, terminal/file opening and updater installation require the desktop app;
the browser sandbox simulates the supported workflows in memory.
