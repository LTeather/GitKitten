# Packaging and releases

[Developer guide](development.md) · [GitHub setup](github.md) · [Repository guidance](../AGENTS.md)

Use this guide to package a desktop build, configure signing or publish an update.
Ordinary pushes and pull requests do not build or release the app automatically.

## Package on your platform

Install the prerequisites and run `npm ci` as described in the
[developer guide](development.md#run-locally). Build native packages on the target OS:

| Platform            | Command                   | Package          |
| ------------------- | ------------------------- | ---------------- |
| Windows             | `npm run build:windows`   | NSIS installer   |
| macOS Apple Silicon | `npm run build:mac:arm64` | DMG              |
| Linux               | `npm run build:linux`     | AppImage and DEB |

Windows and Linux use the host architecture; automated releases target x64.
Install `aarch64-apple-darwin` with `rustup target add aarch64-apple-darwin`
for the explicit Mac build. `npm run build:mac` uses the current Mac's architecture;
Intel Mac builds and updater packages are currently excluded from automated releases.
`npm run build` builds only the frontend.

Installers appear under `src-tauri/target[/TARGET]/release/bundle/`.
Forward additional Tauri options through npm, for example
`npm run build:windows -- --no-sign` for an unsigned local package.

## Version source

`scripts/app-version.mjs` resolves the highest stable `vMAJOR.MINOR.PATCH` tag
reachable from HEAD, falling back to `package.json` when tags are unavailable.
`scripts/tauri.mjs` passes that version to native builds, and Vite injects the same
value into the frontend. Use the npm wrappers so both parts agree. Release jobs
synchronize npm, Cargo and Tauri versions in their build checkout.

The release's notes are written when its draft is created: GitHub's list of merged pull
requests or, when there are none, up to 300 commits since the previous release
(`scripts/release-notes.mjs`, the same rules as the app's **Generate notes**). A
re-run keeps the draft's existing notes, and a failure to write them never stops
the release. Edit the draft or the published release on GitHub to change them.

## Actions build time and queued runners

Release targets run in parallel; separate release runs remain serialized so an
older release cannot finish later and replace the latest update. Each target
uploads only its own assets. The publish job alone writes `latest.json`, preventing
concurrent manifest updates from losing platforms. Failed builds leave a draft,
unless the Mac runner acquisition fallback below succeeds.

Both workflows use native runners for Windows x64, Apple Silicon macOS and
Linux x64. Rust dependency caches use the same per-target key
across the manual build and release workflows. Run **Build and test GitKitten** on
the default branch after toolchain or dependency changes to warm caches available
to future release tags. GitHub scopes caches by ref: one release tag cannot restore
another tag's cache, but can restore the default branch's cache. Cold builds still
compile dependencies. Manual Rust checks use the packaging target directory to
avoid compiling the same dependencies in separate host and target directories.

A queued job can still be waiting for GitHub-hosted runner capacity or account
concurrency limits. In particular, repeated "Waiting for a runner" / "hosted runner
to come online" messages before any steps run can end in a runner-acquisition
failure. GitHub has tracked this [macOS hosting issue](https://github.com/actions/runner-images/issues/15291).
Increasing `timeout-minutes` does not extend runner acquisition: it limits execution
after the job starts.

The release workflow automatically tries the other standard ARM64 image once:
`macos-15` falls back to `macos-26`, and `macos-26` / `macos-latest` fall back to
`macos-15`. It waits for the initial target jobs to finish, then checks GitHub's job
metadata. Fallback requires successful Windows and Linux jobs, a completed failed
or cancelled Mac job, no assigned runner and zero steps. Compilation, packaging,
signing and notarization failures do not trigger it. Cancelling the whole workflow
stops recovery. The fallback uses the same packaging and signature checks and uploads
to the same draft; publication still requires all three signed update platforms.
The original failed job remains visible, so GitHub can mark the overall run as
failed even when fallback succeeds and the publish job completes. Check the
**macos-fallback** and **publish** jobs to see whether recovery published the release.

If both images fail acquisition, retry the Mac job from Actions while this is
still the newest release run. Keep the successful Windows and Linux results and
draft assets; do not publish the draft manually. Avoid repeatedly restarting a job
that is still queued. Older release runs must not be retried after newer releases,
because they could replace the latest update.

Both workflows default to the explicit Apple Silicon image `macos-15`. To try a
different hosted image, set repository **Settings → Secrets and variables → Actions
→ Variables → New repository variable**: `GITKITTEN_MACOS_RUNNER`, for example
`macos-26`. Use a supported standard ARM64 label from the
[GitHub runner list](https://docs.github.com/en/actions/reference/runners/github-hosted-runners);
Intel builds remain excluded. This selects an image, not reserved capacity, and
the hosting issue can affect multiple images. Run the manual build to validate an
alternative before the next release. Removing the variable restores `macos-15`.
Pinning 15 makes the build environment explicit; it is not evidence of better
runner availability than 26. The manual build workflow uses the primary image
only, without the release fallback. Custom runner labels have no automatic fallback.

Workflow edits affect future runs; re-running an existing tag uses that tag's
workflow. The runner variable can be changed for retries of tags that already
contain this override. Older tags with a literal `macos-latest` ignore it; use a
new stable tag containing these changes for the next release.

## Local test builds

To install a test build alongside the production app, use the local variants:

```sh
npm run build:local:windows
npm run build:local:mac
npm run build:local:linux
```

They apply `src-tauri/tauri.local.conf.json`, which packages **GitKitten Local**
(`gitkitten-local`) with its own identifier. It therefore installs to a separate
location and keeps separate settings, window state and GitHub sign-in vault
entry. The local build never checks for updates, so it cannot be replaced by a
production release.
The **Build and test GitKitten** workflow builds all three desktop targets and
uploads artifacts. It does not run on pushes or pull requests; start it manually
from the Actions tab. Automatic builds happen only through the tag-triggered
release workflow.
Artifacts from this manual workflow are unsigned for internal use. Tagged releases
also work without publisher signing; signing and notarization are optional.

## Publisher signing and notarization

Publisher signing is optional and separate from the updater key below. With no
publisher configuration, tagged releases continue to build and publish all three
platforms, using the existing updater signatures. Windows publisher signing and
macOS notarization are skipped. These packages can show operating-system trust
warnings; signing does not need to be set up to continue releasing.

Unsigned macOS bundles are ad-hoc signed (`bundle.macOS.signingIdentity` is `-` in
`tauri.conf.json`). Without a complete bundle signature, Gatekeeper reports a
downloaded app as "damaged" and offers no way to open it. With ad-hoc signing,
users can choose **Open Anyway** under **System Settings → Privacy & Security**
after the first blocked launch. When signing secrets are configured,
`APPLE_SIGNING_IDENTITY` overrides this value and the release is notarized.

Once a platform's publisher configuration is supplied, the workflow requires the
complete configuration and verifies its signatures. Partial configuration fails
with the missing variable names rather than silently falling back to unsigned
packages. To require publisher signing for both Windows and macOS, set repository
Actions variable `GITKITTEN_REQUIRE_PUBLISHER_SIGNING` to `true`. Leave it unset or
`false` to keep signing optional. No accounts or credentials are created by the
workflow; the following setup is only needed to opt into publisher signing.

For Windows, the workflow uses [Azure Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations)
through Tauri's custom signing command. Create an Artifact Signing account, complete
publisher identity validation, and create a **Public Trust** certificate profile.
Create an Entra application/service principal and assign it the **Artifact Signing
Certificate Profile Signer** role for that profile. Configure a GitHub Actions
federated credential with issuer `https://token.actions.githubusercontent.com`,
audience `api://AzureADTokenExchange`, and subject
`repo:OWNER/REPOSITORY:ref:refs/tags/TAG` for the exact release tag. Add a credential
for each subsequent tag, or use an appropriately restricted flexible federated
credential policy for release tags. The workflow uses OIDC; no Azure client secret
or exportable Windows private key is required.

Set these repository **Actions variables**:

| Variable                            | Value                                          |
| ----------------------------------- | ---------------------------------------------- |
| `AZURE_CLIENT_ID`                   | Application/client ID of the Entra application |
| `AZURE_TENANT_ID`                   | Entra directory/tenant ID                      |
| `AZURE_SUBSCRIPTION_ID`             | Subscription containing the signing account    |
| `AZURE_SIGNING_ENDPOINT`            | Account's regional HTTPS endpoint              |
| `AZURE_SIGNING_ACCOUNT`             | Artifact Signing account name                  |
| `AZURE_SIGNING_CERTIFICATE_PROFILE` | Public Trust certificate profile name          |

The endpoint must match the account's region, for example
`https://weu.codesigning.azure.net`. The workflow installs the pinned Microsoft
Artifact Signing client and uses the runner's x64 Windows SDK SignTool with SHA-256
and RFC 3161 timestamps. Tauri signs the application, uninstaller and installer
during packaging, before the updater signature is created. The signing command
verifies each signature; a final check verifies the application and installer.
Signing establishes publisher identity; new releases can still show SmartScreen
reputation warnings. See [Tauri's Windows signing guide](https://v2.tauri.app/distribute/sign/windows/).

For macOS, use an Apple Developer account with a **Developer ID Application**
certificate and its private key exported as a password-protected `.p12`. Configure
these repository **Actions secrets**, following [Tauri's macOS signing guide](https://v2.tauri.app/distribute/sign/macos/):

| Secret                       | Value                                                          |
| ---------------------------- | -------------------------------------------------------------- |
| `APPLE_CERTIFICATE`          | Base64 contents of the exported `.p12`                         |
| `APPLE_CERTIFICATE_PASSWORD` | Password protecting the `.p12`                                 |
| `APPLE_SIGNING_IDENTITY`     | Full `Developer ID Application: Publisher (TEAMID)` identity   |
| `APPLE_ID`                   | Apple account email                                            |
| `APPLE_PASSWORD`             | App-specific password for notarization, not the login password |
| `APPLE_TEAM_ID`              | Apple Developer team ID                                        |

Tauri imports the certificate into its temporary build keychain, signs and
notarizes the Apple Silicon app, and staples the application ticket. The workflow
checks the code signature, stapled ticket and Gatekeeper assessment before the
release's publish job can run. When signing is configured or explicitly required,
missing credentials, ad-hoc identities, failed signing or failed notarization stop
publication. Failed jobs may leave draft
assets; do not publish those drafts manually. Never commit certificates or keys,
or paste them into issue reports or chat.

After account setup, validate a signed release on clean Windows and macOS machines.
Local checks cannot prove publisher verification, OIDC access or Apple's notary
service is configured successfully.

## Automatic updates (no hosted website)

The interface is bundled inside GitKitten. GitHub Releases hosts the signed update
files and `latest.json`; no website, web server or paid hosting is required.
The app checks at startup and every six hours, and Settings has a manual check.
A pop-up announces a new version, and the user installs it when ready from there,
Settings or the footer. Dismissing the pop-up hides it until the next launch or
manual check from the menu. Windows may close the app to
run its updater; macOS/Linux show a restart button after installation. Active Git
operations disable the install/restart buttons. Offline failures never prevent
normal app use; retry from Settings.

### One-time release setup

1. Generate a signing key outside this repository:
   `npm run tauri -- signer generate -w /safe/location/gitkitten.key`.
   Back up the private key securely: future updates must use the same key.
2. Add the **contents** of `gitkitten.key.pub` as repository Actions variable
   `GITKITTEN_UPDATER_PUBLIC_KEY`. Add the private-key contents as Actions secret
   `TAURI_SIGNING_PRIVATE_KEY`, and its password as secret
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (empty if no password).
3. Use a public GitHub repository for release downloads. Publisher signing and
   notarization are optional; see [setup](#publisher-signing-and-notarization) when
   you are ready to enable them. The configured endpoint is
   `https://github.com/LTeather/GitKitten/releases/latest/download/latest.json`.
   If the source repository is private, publish assets to a separate public release
   repository and change both the endpoint and the release action's `owner`/`repo`
   inputs, using a token with access to that repository. GitHub sign-in inside the
   app does not authenticate these update downloads. Never embed a GitHub token.
4. Create and push a stable version tag, for example:

   ```sh
   git tag v0.2.0
   git push origin v0.2.0
   ```

   The tag is the release version. CI sets the npm, Tauri and Cargo versions in
   its build checkout automatically; no manual version edits are needed. Local
   builds also take their version from the latest tag in their history.
   The tag shown is an example, not an instruction to reuse an existing release.
   Choose a new stable version higher than the published one.

5. The workflow checks the frontend once, creates a draft GitHub Release, then
   builds and signs all three platforms concurrently. A single publish job assembles
   and verifies the complete update manifest after every build succeeds, then publishes it as the
   latest release. Installed apps discover it on their next update check.
   Failed builds leave a draft and do not publish a partial update. Ordinary
   commits do not publish updates. Only stable `vMAJOR.MINOR.PATCH` tags are
   accepted; prerelease tags do not enter the stable update feed. Use increasing
   versions: installed apps only offer releases newer than their current version.

### Releasing from local machines

To release without using GitHub Actions, build each target on its own machine with
`scripts/release-local.mjs`. It needs the [GitHub CLI](https://cli.github.com)
signed in with `gh auth login`, and produces the same draft, asset names and
`latest.json` as the workflow.

A tag ending in `L`, such as `v1.1.0L`, marks a local release. The release workflow
skips these tags, so pushing one starts nothing on GitHub. It still names version
1.1.0: the app, installers, update manifest and release title all show 1.1.0, and
installed apps update to it like any other release. Tags without the `L` keep
releasing through Actions as before. The workflow file at the tagged commit decides,
so the tag must be on a commit that includes the `!v*L` filter.

On each building machine, copy `.env.example` to `.env` and fill it
in once. The scripts load it automatically; Git ignores it. It points at the updater
private key file with `TAURI_SIGNING_PRIVATE_KEY_PATH` rather than holding the key.
Keep that file outside the repository. Variables set in the shell take precedence.

1. From the commit to release, run `npm run release:tag -- 1.2.0`, or give `patch`,
   `minor` or `major` to raise the latest version. It tags the commit `v1.2.0L` and
   pushes only that tag. It refuses uncommitted changes, an unpushed commit, a version
   that is not higher than every release, and a commit whose workflow lacks the
   `!v*L` filter. The build commands also refuse a tag without the `L`, which the
   workflow would build.
2. On each platform, check out the tag with a clean working tree and run its
   command: `npm run release:windows` on Windows x64, `npm run release:mac` on an
   Apple Silicon Mac and `npm run release:linux` on Linux x64 (WSL works). Each
   refuses to run on the wrong system. The first one creates the draft with generated
   notes. Each runs the checks (skip them by adding `-- --skip-checks`), builds its target
   with updater packages and uploads them. The public key comes from
   `GITKITTEN_UPDATER_PUBLIC_KEY` or the repository variable, and the two must match.
   `tauri.conf.json` is not changed.
3. From any machine, run `npm run publish`. It writes `latest.json` only when
   all three signed updates are present, then publishes the release as the latest.
   `npm run publish -- --skip-linux` publishes with only Windows and macOS. That
   release has no Linux download, and Linux copies report that they could not check
   for updates until a later release includes Linux again.

Publisher signing applies when its usual environment variables are set on the
building machine (`APPLE_*` for macOS notarization, listed in `.env.example`); otherwise packages are unsigned,
as in CI. Release one version at a time, and never publish an older tag after a newer one.

Install the first updater-enabled release once manually. Subsequent releases can
be installed inside the app. Ordinary local/CI builds remain unsigned and show
"Updates are not configured for this build." For a local updater-enabled build,
set `GITKITTEN_UPDATER_PUBLIC_KEY`, run `node scripts/configure-updater.mjs`, and
build with `TAURI_SIGNING_PRIVATE_KEY` (and its password) in the environment.
The configuration script writes the public key into `tauri.conf.json`; retain it
for subsequent local builds or restore the development configuration afterward.
Updater signatures are separate from Windows code signing and macOS notarization.
Linux automatic updates use AppImage; `.deb` users should use package installation.
