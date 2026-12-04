# Repository guidance

## Project

GitKitten is a local-first desktop Git client for Windows, macOS and Linux. The
frontend uses React 19, TypeScript and Vite; the native backend uses Rust and Tauri 2.
Use `README.md` for the public overview and `docs/development.md` for build, OAuth
and release instructions.

## Setup and commands

- Prerequisites: Node.js 24+, stable Rust (1.94+), Git 2.35+, and the platform's
  Tauri prerequisites.
- Install dependencies: `npm ci`.
- Desktop development: `npm run desktop`.
- Browser preview: `npm run dev`, at `http://127.0.0.1:1420`. Outside Tauri the app
  runs against the in-memory sandbox in `src/sandbox/`, which simulates Git and GitHub
  with sample data. Never give browser mode real Git, filesystem or network access.
- Frontend checks: `npm run check` (TypeScript and Vitest).
- Production frontend build: `npm run build`.
- Formatting: `npm run format:check`; use `npm run format` for intentional fixes.
- Browser tests: `npx playwright install chromium`, then `npm run test:ui`.
- Rust formatting: `cargo fmt --manifest-path src-tauri/Cargo.toml --check`.
- Rust tests: `cargo test --manifest-path src-tauri/Cargo.toml --locked`.
- Rust linting: `cargo clippy --manifest-path src-tauri/Cargo.toml --locked -- -D warnings`.
- Release-version script tests: `node --test scripts/release-version.test.mjs`.

## Code map

| Location                         | Responsibility                                       |
| -------------------------------- | ---------------------------------------------------- |
| `src/components/`                | UI panels, dialogs, graph and diff rendering         |
| `src/hooks/useRepository.ts`     | Repository navigation, refreshes and mutation state  |
| `src/hooks/useGitHubAuth.ts`     | Frontend account lifecycle                           |
| `src/api.ts`, `src/types.ts`     | Typed desktop bridge and frontend models             |
| `src/graph.ts`, `src/diff.ts`    | Pure algorithms with adjacent Vitest tests           |
| `src/sandbox/`                   | Simulated Git/GitHub backend for the browser preview |
| `src/demo.ts`                    | Static sample snapshot used by test fixtures         |
| `src-tauri/src/git.rs`           | Git execution, parsing and serialized mutations      |
| `src-tauri/src/github.rs`        | GitHub device OAuth, API access and OS-vault storage |
| `src-tauri/src/credentials.rs`   | Authenticated loopback ASKPASS bridge                |
| `src-tauri/src/lib.rs`           | Tauri commands, settings and filesystem watching     |
| `tests/ui/`                      | Playwright interaction tests and mocked desktop IPC  |
| `scripts/`, `.github/workflows/` | Branding, versioning, updater setup and CI/releases  |

## Implementation conventions

- Follow the existing component, hook and Rust service boundaries. Keep frontend
  bridge calls and their Rust command contracts in sync, including serialized
  field names and structured errors.
- Invoke Git directly with argument arrays. Never accept arbitrary shell commands
  from the UI. Preserve literal pathspec handling and path validation.
- Serialize repository mutations using the existing lock keyed by the common Git
  directory, so linked worktrees share a lock. Keep `GIT_OPTIONAL_LOCKS=0` for
  refresh reads and retain debounced filesystem notifications.
- Preserve request-generation guards so stale asynchronous results cannot replace
  the selected repository, commit or diff.
- Keep pull fast-forward-only by default. Preserve explicit merge actions and the
  absence of a force-push action. Preserve existing local PR branches on checkout;
  fetched PR updates remain available through remote refs for an explicit merge.
- Preserve the GitHub sign-in gate across repository entry points and shortcuts.
  Signing out must close the active repository view.
- Keep OAuth API tokens separate from Git transport credentials. Store tokens in
  the OS vault, never in frontend storage, logs, fixtures or committed files.
  Device OAuth uses a public client ID and no embedded client secret.
- Retain preview limits, binary-file handling and the sandbox boundary: the
  sandbox loads only outside Tauri and keeps every change in memory. When a Git or
  GitHub command changes, update its sandbox simulation to match.
- Use existing CSS patterns and accessible names for controls. Preserve keyboard
  navigation, resizable panels and clear busy/error states.

## Validation

Run checks appropriate to the change. Frontend logic changes should pass
`npm run check` and `npm run build`; UI interaction changes should also pass the
relevant Playwright tests. Rust changes should pass formatting, Rust tests and
Clippy. CI does not run on pushes or pull requests, so run these checks locally;
the manually triggered build workflow runs the full suite on every desktop target.

Add focused regression coverage for changed behavior using the existing test
patterns. Git tests must use disposable temporary repositories. Browser tests must
mock desktop IPC and account responses rather than access live accounts or mutate
someone's repository. Never exercise destructive Git actions against this checkout
to test the app.

For documentation-only changes, check commands and relative links and inspect any
images. For UI changes, capture the affected state and check it visually. State
what was validated and any checks that could not run.

## Documentation and assets

- Keep the README focused on public visitors: what the app does, screenshots,
  installation, getting started and current limitations. Put detailed maintainer
  instructions in `docs/development.md`.
- Store README screenshots in `docs/images/`, use repository-relative links and
  descriptive alt text, and label demo data. Never publish private repository
  names, account information or credentials in screenshots.
- `public/brand/gitkitten-logo.png` is the active artwork source. After intentional
  branding changes, run `npm run brand` to regenerate wordmarks and native icons;
  the script preserves the source. See `docs/branding.md`.
- Do not hand-edit generated build outputs or commit `node_modules/`, `dist/`,
  `src-tauri/target/`, `test-results/` or signing keys.

## Releases

Native packages must be built on their target OS. Stable `vMAJOR.MINOR.PATCH` tags
trigger the release workflow, which synchronizes package versions, signs updater
artifacts and publishes only after all four update targets are verified. Ordinary
commits do not publish releases. Follow `docs/development.md` for signing and OAuth
configuration; keep private keys and tokens out of source control.
