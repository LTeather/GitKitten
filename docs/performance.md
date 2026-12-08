# Performance checks

[Developer guide](development.md) · [User guide](workflows.md)

Run `node scripts/benchmark.mjs` with Node 24+ and Git installed. It generates
10,000 commits in a disposable temporary repository and removes only that folder.
There is no network access. Frontend workloads use 50,000 commits, 10,000 refs
and 50,000 source lines. `--baseline` reproduces the previous repeated graph scans.

Measured on the development Windows machine, Node 26.12.1, December 5, 2026:

| Workload                                        |   Median |
| ----------------------------------------------- | -------: |
| Layout 50,000 commits                           |  10.8 ms |
| Prepare 30 scroll windows, previous scans       | 294.4 ms |
| Prepare 30 scroll windows, indexed refs/matches |  10.4 ms |
| Compare 50,000 source lines                     |   4.9 ms |
| Parse 50,000 diff lines                         |   2.9 ms |
| Git history, 10,000 commits                     |  98.2 ms |
| Git literal search, 10,000 commits              |  81.7 ms |
| Git whole-file diff, 50,000 lines               |  72.6 ms |

The script reports median/max of three runs and heap deltas, which are affected
by garbage collection and are not peak memory. Machine and cache state affect
timings. Native Git numbers include process startup and output collection.

`npm run test:ui -- tests/ui/repository-checks.spec.ts` also exercises 50,000
commits and a 50,000-line diff with mocked desktop IPC. It bounds visible graph
and diff rows below 100, verifies bottom-of-file line selection across unified
and split views, and checks Chromium JavaScript heap below 250 MiB. A focused run
used 95.8 MiB and rendered 45 diff rows. This is renderer JavaScript heap, not
total desktop process memory. The fixture must open within 15 seconds, including
test setup and sign-in; these generous regression limits are not product SLAs.

Graph reference grouping, width calculation and loaded search results are cached
between scrolls. Refreshes reuse identical commit arrays. Large diffs render only
the viewport plus overscan while keeping original hunk/line identities for commit
selection. Syntax preview and merge comparison limits remain in force.

Reading a repository's state (`snapshot` in `git.rs`) needs more than a dozen Git
commands, and starting each one is most of its cost on Windows. Independent reads run
in five parallel groups. Medians in disposable repositories with a release build on the
development Windows machine (16 threads, Git 2.46.1), December 7, 2026:

| Workload                                     | One by one | Five groups |
| -------------------------------------------- | ---------: | ----------: |
| Snapshot, 20 files                           |     431 ms |      123 ms |
| Snapshot, 8,000 files, 300 branches          |     482 ms |      144 ms |
| Merge and refresh, 20 files                  |   1,161 ms |      562 ms |
| Merge and refresh, 8,000 files, 300 branches |   1,509 ms |      877 ms |

Rendering follows rows, not pixels: the history and diffs render again only when another
row scrolls into view, and typing a commit message leaves the history and the changed
files alone. Renderer main-thread time in a production build with the mocked desktop
bridge (50,000 commits, a 50,000-line diff, 2,000 changed files), typical of two runs in
headless Chromium on the development Windows machine, December 8, 2026:

| Workload                               |   Before |  After |
| -------------------------------------- | -------: | -----: |
| Scroll history, 200 steps of 8 px      |   870 ms | 600 ms |
| Scroll a large diff, 200 steps of 8 px | 1,410 ms | 630 ms |
| Type 30 characters of a commit message | 1,230 ms | 190 ms |
| JavaScript heap after these            |   82 MiB | 78 MiB |

The watcher asks Git which changed paths are ignored. It remembers ignored folders, so a
build or package install writing to them stops starting Git after the first batch. For
3,200 new files in `node_modules`, that batch went from 100 Git processes (5.4 s) to 4
(0.5 s). Edits to working files reread the repository's state but not its history, and
changes made while the window is hidden wait until it is seen again.

On Windows, minimising hides the page and asks WebView2 for its low memory level
(`src-tauri/src/background.rs`). Private memory of all the app's processes on the welcome
screen, in a debug build on the same machine, December 8, 2026, two runs each:

| State                    |     Before |      After |
| ------------------------ | ---------: | ---------: |
| Open                     | 200-201 MB | 200-229 MB |
| Minimised for 20 seconds | 199-200 MB | 161-163 MB |
| Restored for 8 seconds   | 200-201 MB | 208-212 MB |

Diffs are read only up to the 2 MB preview limit, after which Git is stopped, so a huge
diff no longer passes through the app's memory.

These checks cover renderer workloads and bounded Git calls. They do not measure
live GitHub requests, credential helpers, installer startup or total native process
memory. Re-run the affected workload when changing virtualization or indexing;
keep the recorded environment and date with any new measurements.
