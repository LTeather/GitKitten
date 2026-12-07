# README screenshots

[Public overview](../README.md) · [Developer guide](development.md) · [Branding](branding.md)

README images show the current app with invented data from the browser sandbox.
Use **Dark** mode and the **Default** lavender accent (`#ad98ff`) for every capture.
The app normally defaults to System mode; set Dark explicitly for documentation.

## Capture procedure

1. Run `npm ci` if needed, then `npm run dev`. Open `http://127.0.0.1:1420` in a
   fresh browser context with a 1600 × 1100 CSS-pixel viewport and device scale 1.
   Use the `en-GB` locale and `Europe/London` timezone for consistent formatting.
   Emulate `prefers-reduced-motion: reduce` for stable captures; leave the app's
   motion preference following the system. Keep Default diff text size and wrapping
   off so the screenshots represent the default display.
2. Choose **Sign in with GitHub**, then **Open a repository**. In the browser these
   are simulated actions: they open the sample `idle-airways` repository without
   real authentication or filesystem access. Keep the **BROWSER SANDBOX** label.
3. Open **Account menu → Settings**, choose **Theme: Dark**, and confirm
   **Accent colour: Default**. Close Settings. With Playwright, check that `html`
   has `data-theme="dark"` and its `--accent-fill` style is `#ad98ff`.
4. Capture the workspace, diff and PR views before changing the sample repository.
   The merge-editor capture deliberately creates a conflict in the sandbox only:

   | File                           | View                                                                                                                           |
   | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
   | `docs/images/workspace.png`    | Changes tab with file checkboxes, Amend/Undo controls and the labelled commit graph                                            |
   | `docs/images/split-diff.png`   | Select `src/components/FlightBoard.tsx`, then choose Split diff; show line and hunk checkboxes                                 |
   | `docs/images/pull-request.png` | Close the diff, open Branches → Pull requests, expand “Light up the gates” (#14); include CI checks, review and merge controls |
   | `docs/images/merge-editor.png` | Three-way conflict view with Base, Current, Incoming and the editable resolved result                                          |

   For the merge image, close GitHub, open **Branches**, stash all working changes
   with the message `Before merging`, and confirm a merge of `feature/flight-board`
   into `main` from its context menu. Open the conflicted
   `src/components/FlightBoard.tsx` file and choose **Three-way view**. Leave the
   conflict unresolved so the source differences and result markers are visible.
   Use a 1920 × 1100 viewport for this image so the filename and three source panes
   fit. Use 1600 × 1500 for the PR image so its formatted description, reviewer
   decisions, conversation and close/draft actions fit alongside review and merge controls. The
   workspace and split diff use 1600 × 1100. Never reproduce the merge on a real
   repository.

   Keep the current coloured lane headers and branch/tag labels in the workspace
   capture. The GitHub panel should show its Repositories, Pull requests, Issues
   and Actions tabs; keep the Pull requests tab selected for `pull-request.png`.
   Keep the PR's Open/Closed list filter visible and wait for Markdown, reviewers
   and checks to finish loading. Do not request reviewers or edit the PR merely
   to prepare a screenshot; the sample already supplies those states.
   Wait for the conversation count and reviewer decision to appear before taking
   the PR capture. Recent sample timestamps can appear as relative ages; preserve
   the app's display rather than substituting dates.
   Capture the workspace with the command palette closed and no search/filter
   active. Do not add pins merely to prepare the image; use the initial sample state.

5. Wait for the launch screen to disappear, fonts to load, and PR checks/details to
   finish loading. Move the pointer into empty space to avoid
   hover tooltips, and capture PNGs with animations disabled. Inspect every image
   for clipping, loading states, accidental personal data and the correct colours.
   Keep the full merge controls visible in the PR capture; the taller viewport
   avoids cutting them off. Sample commit dates are relative to the capture date.
6. Keep image links relative to the repository and provide useful alt text in
   `README.md`. Run Prettier on edited Markdown and verify local links.

The existing Playwright dependency can capture these views with
`page.screenshot({ path, animations: 'disabled' })`. Install its Chromium browser
with `npx playwright install chromium` if needed. Use a fresh context for each
capture session; avoid reusing personal browser storage. Screenshots should record
the running UI rather than composited or generated mockups.

Theme and accent controls use the shared `ChoicePicker`: select the menu item
with `data-value="dark"`, then verify **Theme: Dark** and **Accent colour: Default**.
Wait for the appearance save to complete before closing Settings. A capture script
should block requests to external origins and assert there are no page errors.

The README shows the workspace image and screenshot gallery directly, without a
dropdown. Keep captions short; workflow instructions belong in the
[user guide](workflows.md).

The version in the footer comes from the highest stable tag reachable from HEAD
(or the package version fallback). Capture the running value; do not edit the image
to substitute a version number. Record sample content as-is even when dates move
between capture sessions.

## Sandbox boundaries

The browser sandbox handles repository and GitHub commands in memory. Do not give
it live GitHub tokens, local repository paths or native filesystem access. External
file actions and updater installation require desktop validation. A reload resets
the simulated repositories, account and settings; local layout/view preferences
can survive, so a fresh browser context is the reliable starting point.
