# Documentation screenshots

[Public overview](../README.md) · [User guide](workflows.md) · [Branding](branding.md)

The README and user guide use real captures of the browser sandbox, with its invented
sample data. Every image uses **Dark** mode and the **Default** lavender accent
(`#ad98ff`), with the **BROWSER SANDBOX** label visible.

## Capture everything

```sh
npm ci                              # if needed
npx playwright install chromium     # once
npm run dev                         # leave running
npm run screenshots                 # in a second terminal
```

`scripts/screenshots.mjs` writes every image into `docs/images/`. To retake only some,
name them: `npm run screenshots -- actions history`.

For each image the script:

1. opens a fresh browser context: 1600 × 1100 CSS pixels unless listed otherwise,
   device scale 1, locale `en-GB`, timezone `Europe/London`, reduced motion;
2. blocks every request outside the local server;
3. signs in and opens the sample `idle-airways` repository, both simulated;
4. sets **Settings → Theme** to **Dark**, and stops if the accent is not `#ad98ff`;
5. sets up the view, moves the pointer out of the way, waits for fonts, and captures
   with animations disabled. Any page error stops the run.

## The images

| File in `docs/images/` | What it shows                                                                                                          | Viewport    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------- |
| `workspace.png`        | Changes with line counts, the compact commit form, last-commit actions and the labelled graph                          | 1600 × 1100 |
| `split-diff.png`       | `src/components/FlightBoard.tsx` in **Split diff**, with hunk and line checkboxes                                      | 1600 × 1100 |
| `history.png`          | The **Repository** tab beside history filtered to the author Demo Kitten                                               | 1600 × 1100 |
| `pull-request.png`     | **Light up the gates** (#14) with the sidebar widened to 560 pixels: checks, reviewers, conversation, review and merge | 1600 × 1450 |
| `actions.png`          | The **Actions** tab with the failed run **Live departure board** (#41) expanded                                        | 1600 × 1100 |
| `merge-editor.png`     | After stashing changes and merging `feature/flight-board` into `main`, the unresolved file in **Three-way view**       | 1920 × 1100 |

Prepare views only through the app, in the sandbox. Do not edit pull requests, change
pins or alter sample content to decorate a screenshot.

## Check before publishing

Look at every image before committing it:

- nothing is clipped, missing or still loading;
- colours are the Dark theme with the Default accent;
- no private names, accounts or credentials appear;
- pull-request close/draft actions and merge-editor save controls fit.

Keep the app's real footer version and relative dates. Never composite UI, edit
version text or generate mock screenshots.

In Markdown, use repository-relative links and descriptive alt text. Keep images
directly visible under their headings in the README, and next to the matching task in
`docs/workflows.md`; do not put them in dropdowns.

## Sandbox boundary

The sandbox handles Git and GitHub commands in memory. Never give it live tokens,
repository paths, native filesystem access or real Git. A reload resets repositories,
sign-in and settings, but some view preferences survive, which is why each capture
uses a fresh context. Native credentials, external file actions and updates need
separate desktop testing.
