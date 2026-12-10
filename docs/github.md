# GitHub integration

[Developer guide](development.md) · [User guide](workflows.md#github-pull-requests-issues-and-actions) · [Release setup](releases.md)

The desktop app uses device OAuth for GitHub API access. Git transport uses the
user's existing SSH agent or credential helper. The browser sandbox simulates both
without credentials or network access.

## Default sign-in and fork setup

Users click **Sign in with GitHub** and authorize in their browser. GitKitten's
registered public client ID is included by default, so normal builds need no
additional OAuth configuration. Users do not register their own application or
enter client IDs.

For a fork or a different OAuth registration, the build owner can override it:

1. Open [GitHub OAuth apps](https://github.com/settings/developers) and register
   GitKitten with a homepage and callback URL. Device flow does not use a callback;
   a development callback such as `http://127.0.0.1` is sufficient for registration.
2. Enable **Device Flow** on that application.
3. Set the public `GITKITTEN_GITHUB_CLIENT_ID` environment variable before building.
   No client secret is used or embedded.

PowerShell:

```powershell
$env:GITKITTEN_GITHUB_CLIENT_ID = 'your-public-client-id'
npm run desktop
# Or package a build with this client ID embedded:
npm run build:windows
```

macOS/Linux:

```sh
GITKITTEN_GITHUB_CLIENT_ID=your-public-client-id npm run desktop
```

For CI overrides, set the repository Actions variable `GITKITTEN_GITHUB_CLIENT_ID`.
An unset or empty variable uses GitKitten's registered default. A nonempty runtime
environment variable takes precedence over the build-time value and default.

Authorization uses GitHub's device OAuth flow: the browser opens automatically,
GitKitten displays the one-time code, and polling respects GitHub's interval and
slow-down responses. Cancelling stops polling. Tokens are stored in the OS vault
(Windows Credential Manager, macOS Keychain, or Linux Secret Service). A functioning
Secret Service/keyring is required for GitHub sign-in on Linux. Sign-out removes the
local token; revoke server-side access in GitHub's authorized-app settings if needed.

At launch GitKitten asks GitHub to confirm the saved session. If GitHub cannot be
reached, or takes longer than five seconds, it goes on with the public profile (name,
login and avatar) from the last confirmation, so local work stays available. It asks
again every minute and when the connection returns. An expired or revoked session
still has to sign in again. The profile is kept in local storage, never the token,
and is removed when you sign out.

GitHub API tokens and Git transport credentials are separate. For cloning/pushing,
use an existing SSH setup or Git credential helper. OAuth requests `repo read:user read:org`
to support private repositories and pull request writes (create, review, merge).
Organisation access is requested during the same sign-in. The clone list includes
repositories available through ownership, collaboration and organisation membership.
Existing users should sign out and sign in again to authorize the additional scope.
GitKitten cannot grant access on an organisation's behalf: if its OAuth app policy
restricts access, grant or request GitKitten access in GitHub's authorized OAuth apps
settings. For SAML organisations, establish an active SSO session before authorizing
GitKitten; GitHub may require revoking the old authorization and signing in again.
See [GitHub's OAuth authorization guide](https://docs.github.com/en/apps/oauth-apps/using-oauth-apps/authorizing-oauth-apps).

### GitHub Enterprise Server and token renewal

While signed out, expand **Settings → GitHub account**, select the Enterprise
server option, and save the HTTPS server host and the public client ID registered
on that server. Its OAuth application must have device flow enabled. Sign out
before switching servers. The backend validates hosts and uses the selected host
for API/OAuth URLs, matching repository remotes and credential-vault entries.

When an OAuth response includes expiring access and refresh tokens, both are stored
in the OS vault and renewed before expiry. Refresh exchanges are serialized to
avoid consuming the same rotating token twice. Revoked or expired refresh tokens
require signing in again. Enterprise avatars are fetched on the desktop side and
returned as data URLs rather than expanding the webview policy dynamically.

## GitHub rendering and notifications

`Markdown.tsx` uses `marked` tokens to build React elements for PR/issue text:
headings, lists, read-only task checkboxes, tables, quotes and highlighted code.
It does not embed remote images or HTML. Image references become links, HTML
comments are omitted, and unsafe URL schemes or URLs with credentials are rejected.
Links on the selected GitHub host or github.com open through the existing GitHub
opener; other HTTP(S) destinations require a confirmation displaying the address.
PR and issue content share these rendering and link rules throughout the app.

A fenced code block whose language is `suggestion` renders as the commented line (removed) and its replacement
(added). Writing one only inserts a block into the comment text. Applying one is a
local action, not a GitHub write: `src/suggestions.ts` builds a patch from the pull
request's own patch, with up to three unchanged lines either side as context, and
sends it through the existing `patch_apply` mutation. `git apply` therefore refuses it
unless the working file still has those lines. It is offered only on open pull
requests whose head branch, or `pr/NUMBER`, is checked out, and never when the shown
patch has no context around the line.

Workflow job logs keep the tools' colours. `logLines` in `src/issues.ts` reads only SGR
(`ESC[…m`) colour and text-style codes into styled text spans and drops every other
escape sequence; 256-colour and RGB values become validated hex colours. Logs are
still rendered as text and keep their bounded tail.

PR management uses fixed actions for edits, close/reopen, reviewer requests and
draft changes; the draft action maps to one of two fixed GraphQL mutations.
`github_comment` edits, deletes, reacts and resolves threads, `github_talk` reads one's own
reactions and the review threads with one fixed query, and `github_release` writes releases.
`useRepositoryNames.ts` lazily loads at most five 100-item pages of labels or
assignable people, so those pickers are not an exhaustive list for very large
repositories. Issue text and label search terms remain literal in the backend.

`github_security` only reads: one page of 100 open Dependabot alerts and one of code
scanning alerts, through `src-tauri/src/github/security.rs`, which accepts only a
validated owner and repository. A 403 or 404 that is not a rate limit becomes that kind's
`unavailable` reason rather than an error, since GitHub answers so when alerts are turned
off, code scanning never ran or the account may not see them. The OAuth `repo` scope
includes `security_events`, so no new permission is asked for. The inbox reads alerts
only when it reads GitHub's searches, for at most five recent repositories, and lists
only critical and high ones; a repository whose alerts cannot be read is skipped.

`useAlerts.ts` starts checking after 15 seconds and polls review requests/failed
checks every minute. Workflow tracking covers at most ten recent projects, checks
active runs every 15 seconds, checks other projects every five minutes and schedules
a check ten seconds after a push. The first observation establishes a baseline;
it does not announce historical items. Failed PR checks and failed runs are
deduplicated, and bursts are grouped. Notices appear in-app while focused and use
the native notification bridge otherwise. Native title/body text is capped at 200
characters each. Notifications require the app to be running and obey the Settings
switches; they are separate from the open Actions tab's ten-second refresh loop.
Muted workflows (`src/mutes.ts`) are matched by repository and workflow name. Their
runs, and results that are turned off, are still recorded as seen, so unmuting does not
announce old runs. They are left out of the pull-request deduplication, because search
results do not say which workflow failed.
