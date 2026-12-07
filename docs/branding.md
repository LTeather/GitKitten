# GitKitten branding

The application and installers consume `public/brand/gitkitten-logo.png`, the selected
purple kitten artwork. The active source was updated during implementation; it is
preserved by the packaging script. Light/dark wordmark PNGs sit alongside it, and
Windows/macOS/Linux icon derivatives live in `src-tauri/icons/`.

Run `npm run brand` after changing the selected source. The script creates native
icons and preview sheets at 16, 32, 64 and 256 pixels, without editing the source.
It trims transparent margins to maximize the Windows/Linux mark, producing
`public/brand/gitkitten-app-icon.png` without a background. macOS alone uses the
purple rounded-square composition in `public/brand/gitkitten-macos-icon.png`.
The script generates transparent ICO/PNG assets, then replaces only the macOS
`icon.icns` container with the backed version. In-app logos and wordmarks keep
their original transparent composition.

Initial exploration used the built-in `image_gen` tool, with transparency enabled,
and the following prompt (the active purple refinement supersedes this teal concept):

> Use case: logo-brand. Create an original app logo for GitKitten, a visual Git desktop client. One centered bold geometric kitten head silhouette cleverly integrated with three Git commit dots and branching connection lines. Friendly clever character, minimal flat graphic, crisp clean edges, strong recognizable silhouette readable at 16px. Teal and mint mark with a restrained coral accent, designed for a dark charcoal interface. Transparent background, square canvas, generous safe padding. No text, no watermark, no mockup, no gradients or shadows, no resemblance to GitHub Octocat or GitKraken. This is a production application icon source, single symbol only.

The interface defaults to lavender `#ad98ff` as its main accent to match the selected icon.
Semantic diff colours and secondary graph lanes remain distinct.

GitKitten's product direction blends GitHub Desktop's focused change workflow and
GitKraken's visual commit history. Use that description when introducing the app;
retain GitKitten's own kitten artwork, wordmarks and lavender identity.

## Windows installer

The NSIS installer uses a charcoal and lavender welcome/finish sidebar, a compact
GitKitten wordmark on the step headers, and the application icon for setup and
uninstall. Standard Windows controls remain in place. These assets are configured
in `src-tauri/tauri.conf.json`; the header is also used by the uninstaller.

`npm run brand` regenerates the installer artwork too. To regenerate only the
installer bitmaps, run `npm run brand:installer`. The script derives them from the
existing logo and light wordmark and writes uncompressed 24-bit BMPs to
`src-tauri/installer/` (150 × 57 header, 164 × 314 sidebar). Commit these packaging
assets. PNG previews go to the ignored `test-results/installer-*.png` files.
Package on Windows with `npm run build:windows`.

## Appearance and documentation

Settings offers System, Light and Dark modes; System is the app default. Accent
presets include Default (lavender), Blue, Green, Yellow, Pink, Orange, Purple and
White, plus a custom hex colour. `src/appearance.ts` derives readable text and
contrast colours, and `src/styles/_theme.scss` supplies semantic surface and diff tokens.
Use these tokens for UI work so both colour schemes stay usable.

The stylesheet entry point is `src/styles/main.scss`, importing `_base.scss`,
`_app.scss`, `_theme.scss` and `_motion.scss` in that order. Sass compiles at build time; theme and
accent values remain runtime CSS custom properties. Graph lane colours, author
initials/avatars and local/remote/tag label icons keep references distinguishable
without relying only on the selected accent.

History also uses coloured lane headers/backgrounds and distinct local/remote/tag
labels. Keep lane colours meaningful independently of the chosen accent, and use
the shared BranchPicker/ChoicePicker patterns for consistent menus and focus states.

README screenshots use **Dark** mode and the **Default** accent, regardless of the
capture machine's system appearance. Capture the current browser sandbox with
invented sample data rather than a personal repository. See the
[screenshot procedure](screenshots.md) for settings, views and validation.

The public README uses a short feature list, a workspace image and an always-visible
gallery for diffs, the three-way merge editor and GitHub pull requests. Keep the
GitHub Desktop/GitKraken blend description concise; put detailed controls and
operation limits in the user and developer guides.

PR screenshots include the app's Markdown styling, task lists, reviewer controls
and state actions. Use the rendered sample description rather than compositing
text into a screenshot; linked remote images stay links in the application.

File lists use theme-aware icons from the pinned `material-icon-theme` dependency;
interface controls use Lucide. These are separate from GitKitten's brand artwork.

Motion uses shared duration/easing tokens and a single reduced-motion root state.
Respect the system preference until the user overrides it. Use the same theme and
motion patterns in command palettes, menus, pins and momentary success feedback;
keep semantic diff colours distinct from branch colours and the selected accent.
