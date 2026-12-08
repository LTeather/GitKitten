# Documentation screenshots

[Public overview](../README.md) · [User guide](workflows.md) · [Branding](branding.md)

The README and user guide share fresh captures of the real browser sandbox.
Use invented sample data, **Dark** mode and the **Default** lavender accent
(`#ad98ff`). Keep the **BROWSER SANDBOX** label visible and label demo data in
both documents. Retain GitKitten's existing brand artwork when refreshing screenshots.

## Prepare the browser

1. Run `npm ci` if needed, then `npm run dev`.
2. Open `http://127.0.0.1:1420` in a fresh browser context: viewport
   1600 × 1100 CSS pixels, device scale 1, locale `en-GB`, timezone `Europe/London`.
   Emulate reduced motion and leave the app's motion preference following the system.
3. Choose **Sign in with GitHub**, then **Open a repository**. Both are simulated;
   they open the sample `idle-airways` repository without real credentials or files.
4. Open **Account menu → Settings**. Set **Theme: Dark** explicitly, since the app
   normally follows the system. Verify **Accent colour: Default**, Default diff text
   size and wrapping off, then close Settings after the save completes.
5. Leave the command palette closed and search/filter fields empty. Do not change
   pins or sample content just to decorate a screenshot.

With Playwright, assert `html[data-theme="dark"]` and the root's `--accent-fill`
style equals `#ad98ff`. Appearance controls use `ChoicePicker`; the Dark menu item
has `data-value="dark"`. Block external-origin requests and assert no page errors.
The bundled kitten avatars should load from local sandbox assets.

## Capture the views

Capture workspace, diff and pull-request views before creating the merge conflict.

| File in `docs/images/` | View                                                                                                                         | Viewport    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `workspace.png`        | Changes, aggregate line counts, compact commit form, last-commit actions and labelled graph                                  | 1600 × 1100 |
| `split-diff.png`       | Select `src/components/FlightBoard.tsx`, then **Split diff**, showing hunk and line checkboxes                               | 1600 × 1100 |
| `pull-request.png`     | Repository → Pull requests → **Light up the gates** (#14), with checks, reviewers, conversation and all review/merge actions | 1600 × 1450 |
| `merge-editor.png`     | Three-way conflict editor with Base, Current, Incoming and editable resolved result                                          | 1920 × 1100 |

For the pull request, widen the sidebar from its default 340 pixels to 560 pixels
by dragging **Resize sidebar**. Keep Pull requests, Issues and Actions tabs and the
Open/Closed filter visible. Wait for checks, reviewer decisions and both conversation
items. Do not edit the PR or request reviewers to prepare it. Restore the sidebar
to its default width before capturing the merge editor.

For the merge editor, close GitHub, open **Repository**, stash all working changes
with the message `Before merging`, then use the context menu to merge
`feature/flight-board` into `main`. Open the conflicted
`src/components/FlightBoard.tsx` and choose **Three-way view**. Leave the conflict
unresolved so its source differences and result markers are visible. Perform this
sequence only in the in-memory sandbox.

## Inspect and publish

Wait for the launch screen to disappear, fonts to load and details to settle.
Move the pointer to empty space and capture PNGs with animations disabled:
`page.screenshot({ path, animations: 'disabled' })`. The existing Playwright
installation can do this; install Chromium with `npx playwright install chromium`.

Inspect every capture for clipping, missing images, loading placeholders, private
data and correct colours. PR close/draft actions and merge-editor save controls
must fit. Keep the app's actual footer version and relative dates; never composite
UI, substitute version text or generate mock screenshots.

Use repository-relative image links and descriptive alt text. Keep images directly
visible in the README and next to the matching tasks in `docs/workflows.md`; do not
wrap them in dropdowns. Format the edited Markdown and check image links and sizes.

## Sandbox boundary

The sandbox handles Git and GitHub commands in memory. Never give it live tokens,
repository paths, native filesystem access or real Git execution. A reload resets
simulated repositories, sign-in and settings; local view preferences may survive,
so use a fresh context for each session. Native credentials, external file actions
and updater installation require separate desktop validation.
