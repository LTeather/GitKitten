//! GitHub API credentials are independent from Git's SSH/HTTPS credentials.
use crate::git::{AppError, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Mutex;

const API: &str = "https://api.github.com";
const TOKEN_SERVICE: &str = "dev.gitkitten.desktop";

// OAuth client IDs are public application identifiers, not credentials.
// Shared by every GitKitten build; forks can override this through build config.
pub const CLIENT_ID: &str = "Ov23liXRUZbjSpp5PmJx";

#[derive(Default)]
pub struct GitHub {
    pub pending: Mutex<Option<DeviceSession>>,
    /// Held while renewing, so parallel requests never spend the same
    /// single-use refresh token twice.
    renewing: tauri::async_runtime::Mutex<()>,
}

/// What the OS vault holds. Expiring tokens (8 hours) come with a refresh
/// token (6 months) that is exchanged for a new pair before the access token
/// lapses; each renewal restarts both clocks, so regular use keeps the account
/// signed in. Tokens that never expire are stored without the optional fields.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct Credential {
    access_token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    refresh_token: Option<String>,
    /// Unix seconds when the access token stops working.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    expires_at: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    client_id: Option<String>,
}

/// Renew this long before the access token expires.
const RENEW_MARGIN: u64 = 5 * 60;

impl Credential {
    /// Read a token response from GitHub's OAuth endpoint.
    fn from_response(value: &Value, client_id: &str, now: u64) -> Option<Self> {
        let access_token = value["access_token"].as_str()?.to_owned();
        let refresh_token = value["refresh_token"]
            .as_str()
            .filter(|token| !token.is_empty())
            .map(str::to_owned);
        Some(Self {
            expires_at: value["expires_in"]
                .as_u64()
                .filter(|seconds| *seconds > 0)
                .map(|seconds| now + seconds),
            client_id: refresh_token.as_ref().map(|_| client_id.to_owned()),
            refresh_token,
            access_token,
        })
    }
    /// Read the vault entry; earlier versions stored the bare token.
    fn parse(stored: &str) -> Self {
        serde_json::from_str(stored).unwrap_or_else(|_| Self {
            access_token: stored.to_owned(),
            refresh_token: None,
            expires_at: None,
            client_id: None,
        })
    }
    fn renewable(&self) -> bool {
        self.refresh_token.is_some() && self.client_id.is_some()
    }
    fn due(&self, now: u64) -> bool {
        self.renewable() && self.expires_at.is_some_and(|at| at <= now + RENEW_MARGIN)
    }
}

fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0)
}
pub struct DeviceSession {
    client_id: String,
    device_code: String,
}

#[derive(Serialize, Deserialize)]
pub struct DeviceLogin {
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent("GitKitten/0.1.0")
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .expect("valid HTTP client")
}
fn vault() -> Result<keyring::Entry> {
    keyring::Entry::new(TOKEN_SERVICE, "github.com")
        .map_err(|e| AppError::new("credential_vault", e))
}
fn load() -> Result<Credential> {
    vault()?
        .get_password()
        .map(|stored| Credential::parse(&stored))
        .map_err(|_| AppError::new("github_signed_out", "Connect GitHub in Settings."))
}
fn save(credential: &Credential) -> Result<()> {
    let stored =
        serde_json::to_string(credential).map_err(|e| AppError::new("credential_vault", e))?;
    vault()?.set_password(&stored).map_err(|e| {
        AppError::new(
            "credential_vault",
            format!("Unable to save token securely: {e}"),
        )
    })
}
fn expired() -> AppError {
    AppError::new(
        "github_expired",
        "Your GitHub session has ended. Sign in again in Settings.",
    )
}

pub fn require_sign_in() -> Result<()> {
    load().map(|_| ())
}

async fn read_response(response: reqwest::Response) -> Result<Value> {
    let status = response.status();
    let value: Value = response
        .json()
        .await
        .map_err(|e| AppError::new("github_response", e))?;
    if !status.is_success() {
        let message = value["message"].as_str().unwrap_or("GitHub request failed");
        let code = match status.as_u16() {
            401 => "github_expired",
            403 | 429 => "github_access",
            // Merge refused: not mergeable (405) or the head moved since review (409).
            405 | 409 => "github_rejected",
            _ => "github_request",
        };
        if status.as_u16() == 422 {
            // Validation errors carry the useful detail in `errors`.
            let detail = value["errors"]
                .as_array()
                .and_then(|errors| errors.first())
                .and_then(|error| error["message"].as_str().or(error["code"].as_str()));
            if let Some(detail) = detail {
                return Err(AppError::new(
                    "github_request",
                    format!("{message}: {detail}"),
                ));
            }
        }
        return Err(AppError::new(
            code,
            format!("{message} (HTTP {status}). Check account access or try again later."),
        ));
    }
    Ok(value)
}

impl GitHub {
    pub async fn begin(&self, client_id: String) -> Result<DeviceLogin> {
        if client_id.trim().is_empty() {
            return Err(AppError::new(
                "github_setup",
                "GitHub sign-in is not configured in this build. Set GITKITTEN_GITHUB_CLIENT_ID when building GitKitten. See the README for the one-time app setup.",
            ));
        }
        let response = client()
            .post("https://github.com/login/device/code")
            .header("Accept", "application/json")
            .json(&json!({"client_id":client_id,"scope":"repo read:user"}))
            .send()
            .await
            .map_err(|e| AppError::new("network", e))?;
        let value = read_response(response).await?;
        let device_code = value["device_code"]
            .as_str()
            .ok_or_else(|| {
                AppError::new(
                    "github_setup",
                    value["error_description"].as_str().unwrap_or(
                        "Device flow unavailable. Enable it in your OAuth app settings.",
                    ),
                )
            })?
            .to_owned();
        let login: DeviceLogin =
            serde_json::from_value(value).map_err(|e| AppError::new("github_response", e))?;
        *self.pending.lock().map_err(crate::git::io_error)? = Some(DeviceSession {
            client_id,
            device_code,
        });
        Ok(login)
    }
    pub async fn poll(&self) -> Result<Value> {
        let (client_id, device_code) = {
            let session = self.pending.lock().map_err(crate::git::io_error)?;
            let session = session
                .as_ref()
                .ok_or_else(|| AppError::new("github_login", "Start GitHub sign-in first."))?;
            (session.client_id.clone(), session.device_code.clone())
        };
        let response = client().post("https://github.com/login/oauth/access_token").header("Accept", "application/json")
            .json(&json!({"client_id":client_id,"device_code":device_code,"grant_type":"urn:ietf:params:oauth:grant-type:device_code"}))
            .send().await.map_err(|e| AppError::new("network", e))?;
        let value = read_response(response).await?;
        if let Some(credential) = Credential::from_response(&value, &client_id, now()) {
            let mut pending = self.pending.lock().map_err(crate::git::io_error)?;
            if pending.as_ref().map(|session| session.device_code.as_str()) != Some(&device_code) {
                return Err(AppError::new("github_cancelled", "Sign-in was cancelled."));
            }
            save(&credential)?;
            *pending = None;
            return Ok(json!({"status":"connected"}));
        }
        let error = value["error"].as_str().unwrap_or("unknown_error");
        if matches!(error, "authorization_pending" | "slow_down") {
            return Ok(json!({"status":error}));
        }
        *self.pending.lock().map_err(crate::git::io_error)? = None;
        Err(AppError::new(
            "github_login",
            value["error_description"].as_str().unwrap_or(error),
        ))
    }
    pub fn sign_out(&self) -> Result<()> {
        *self.pending.lock().map_err(crate::git::io_error)? = None;
        match vault()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(AppError::new("credential_vault", e)),
        }
    }
    pub fn cancel(&self) -> Result<()> {
        *self.pending.lock().map_err(crate::git::io_error)? = None;
        Ok(())
    }
    pub async fn get(
        &self,
        resource: &str,
        page: u32,
        owner: Option<&str>,
        repo: Option<&str>,
        number: Option<u32>,
    ) -> Result<Value> {
        let path = read_path(resource, page, owner, repo, number)?;
        self.send(client().get(format!("{API}{path}"))).await
    }

    /// What GitHub knows about one commit: its author's avatar and whether
    /// GitHub verified its signature.
    pub async fn commit_github(&self, owner: &str, repo: &str, oid: &str) -> Result<CommitGitHub> {
        crate::git::validate_oid(oid)?;
        let path = repo_path(Some(owner), Some(repo))?;
        let value = self
            .send(client().get(format!("{API}{path}/commits/{oid}")))
            .await?;
        Ok(commit_github_info(&value))
    }

    /// Avatars for recent commit authors, keyed by lower-case commit email, from
    /// one page of the repository's commits. Only GitHub avatar URLs are kept.
    pub async fn author_avatars(
        &self,
        owner: &str,
        repo: &str,
    ) -> Result<std::collections::HashMap<String, String>> {
        let path = repo_path(Some(owner), Some(repo))?;
        let value = self
            .send(client().get(format!("{API}{path}/commits?per_page=100")))
            .await?;
        Ok(author_avatar_map(&value))
    }

    /// Create, review or merge a pull request. Only these three writes exist.
    pub async fn write(&self, owner: &str, repo: &str, action: PullAction) -> Result<Value> {
        let (method, path, body) = write_plan(owner, repo, &action)?;
        self.send(client().request(method, format!("{API}{path}")).json(&body))
            .await
    }

    /// Send an API request, renewing the access token first when it is about
    /// to expire. A 401 means GitHub did not act on the request, so it is
    /// retried once after renewing, which also covers a wrong system clock.
    async fn send(&self, request: reqwest::RequestBuilder) -> Result<Value> {
        let mut credential = load()?;
        if credential.due(now()) {
            credential = self.renew(&credential).await?;
        }
        let retry = request.try_clone();
        let response = authorized(request, &credential.access_token).await?;
        if response.status() == reqwest::StatusCode::UNAUTHORIZED && credential.renewable() {
            if let Some(retry) = retry {
                let renewed = self.renew(&credential).await?;
                return read_response(authorized(retry, &renewed.access_token).await?).await;
            }
        }
        read_response(response).await
    }

    /// Exchange `stale`'s refresh token for a new token pair. Runs one at a
    /// time; when another request has already renewed `stale`, its result is
    /// used instead, because GitHub accepts each refresh token only once.
    async fn renew(&self, stale: &Credential) -> Result<Credential> {
        let _renewing = self.renewing.lock().await;
        let current = load()?;
        if current.access_token != stale.access_token {
            return Ok(current);
        }
        let (Some(refresh_token), Some(client_id)) = (&current.refresh_token, &current.client_id)
        else {
            return Err(expired());
        };
        // Device-flow tokens are renewed without a client secret.
        let response = client()
            .post("https://github.com/login/oauth/access_token")
            .header("Accept", "application/json")
            .json(&json!({
                "client_id": client_id,
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
            }))
            .send()
            .await
            .map_err(|e| AppError::new("network", e))?;
        let value = read_response(response).await?;
        let Some(renewed) = Credential::from_response(&value, client_id, now()) else {
            // GitHub refused the refresh token (revoked, or unused for six
            // months), so the session cannot come back without signing in.
            if load().ok().as_ref() == Some(&current) {
                let _ = vault()?.delete_credential();
            }
            return Err(expired());
        };
        // Signing out while renewing must not bring the account back.
        if load().ok().as_ref() != Some(&current) {
            return Err(expired());
        }
        save(&renewed)?;
        Ok(renewed)
    }
}

async fn authorized(request: reqwest::RequestBuilder, token: &str) -> Result<reqwest::Response> {
    request
        .bearer_auth(token)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(|e| AppError::new("network", e))
}

fn repo_path(owner: Option<&str>, repo: Option<&str>) -> Result<String> {
    let (owner, repo) = (owner.unwrap_or(""), repo.unwrap_or(""));
    if !valid_component(owner) || !valid_component(repo) {
        return Err(AppError::new("github_repo", "Invalid GitHub repository"));
    }
    Ok(format!("/repos/{owner}/{repo}"))
}
fn pull_number(number: Option<u32>) -> Result<u32> {
    number
        .filter(|number| *number > 0)
        .ok_or_else(|| AppError::new("invalid_request", "Choose a pull request."))
}

fn read_path(
    resource: &str,
    page: u32,
    owner: Option<&str>,
    repo: Option<&str>,
    number: Option<u32>,
) -> Result<String> {
    let page = page.clamp(1, 10000);
    Ok(match resource {
        "user" => "/user".to_string(),
        "repos" => format!("/user/repos?sort=updated&per_page=50&page={page}"),
        "repo" => repo_path(owner, repo)?,
        "pulls" => format!(
            "{}/pulls?state=open&sort=updated&per_page=50&page={page}",
            repo_path(owner, repo)?
        ),
        "pull" => format!("{}/pulls/{}", repo_path(owner, repo)?, pull_number(number)?),
        "pull_files" => format!(
            "{}/pulls/{}/files?per_page=100&page={page}",
            repo_path(owner, repo)?,
            pull_number(number)?
        ),
        _ => {
            return Err(AppError::new(
                "invalid_request",
                "Unsupported GitHub resource",
            ))
        }
    })
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CommitGitHub {
    avatar_url: Option<String>,
    verified: bool,
}

fn commit_github_info(commit: &Value) -> CommitGitHub {
    CommitGitHub {
        avatar_url: commit["author"]["avatar_url"]
            .as_str()
            .filter(|url| is_avatar_url(url))
            .map(str::to_owned),
        verified: commit["commit"]["verification"]["verified"]
            .as_bool()
            .unwrap_or(false),
    }
}

fn is_avatar_url(url: &str) -> bool {
    url::Url::parse(url).is_ok_and(|url| {
        url.scheme() == "https" && url.host_str() == Some("avatars.githubusercontent.com")
    })
}

fn author_avatar_map(commits: &Value) -> std::collections::HashMap<String, String> {
    let mut avatars = std::collections::HashMap::new();
    for item in commits.as_array().into_iter().flatten() {
        let email = item["commit"]["author"]["email"].as_str();
        let url = item["author"]["avatar_url"]
            .as_str()
            .filter(|url| is_avatar_url(url));
        if let (Some(email), Some(url)) = (email, url) {
            avatars
                .entry(email.to_lowercase())
                .or_insert_with(|| url.to_owned());
        }
    }
    avatars
}

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum PullAction {
    Create {
        title: String,
        body: String,
        head: String,
        base: String,
        draft: bool,
    },
    Review {
        number: u32,
        event: String,
        body: String,
    },
    Merge {
        number: u32,
        method: String,
        /// Head commit the user reviewed; GitHub refuses the merge if it moved.
        sha: String,
    },
}

const BODY_LIMIT: usize = 65_536;

fn valid_branch(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 255
        && !value.starts_with('-')
        && !value.contains("..")
        && !value
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || "~^:?*[\\".contains(c))
}

fn write_plan(
    owner: &str,
    repo: &str,
    action: &PullAction,
) -> Result<(reqwest::Method, String, Value)> {
    let base_path = repo_path(Some(owner), Some(repo))?;
    let invalid = |message: &str| Err(AppError::new("invalid_request", message));
    match action {
        PullAction::Create {
            title,
            body,
            head,
            base,
            draft,
        } => {
            let title = title.trim();
            if title.is_empty() || title.chars().count() > 256 {
                return invalid("Enter a title of up to 256 characters.");
            }
            if body.chars().count() > BODY_LIMIT {
                return invalid("The description is too long for GitHub.");
            }
            if !valid_branch(head) || !valid_branch(base) || head == base {
                return invalid("Choose different, valid head and base branches.");
            }
            Ok((
                reqwest::Method::POST,
                format!("{base_path}/pulls"),
                json!({"title":title,"body":body,"head":head,"base":base,"draft":draft}),
            ))
        }
        PullAction::Review {
            number,
            event,
            body,
        } => {
            let number = pull_number(Some(*number))?;
            if !matches!(event.as_str(), "APPROVE" | "COMMENT" | "REQUEST_CHANGES") {
                return invalid("Choose approve, comment or request changes.");
            }
            if event != "APPROVE" && body.trim().is_empty() {
                return invalid("Write a comment for this review.");
            }
            if body.chars().count() > BODY_LIMIT {
                return invalid("The review is too long for GitHub.");
            }
            Ok((
                reqwest::Method::POST,
                format!("{base_path}/pulls/{number}/reviews"),
                json!({"event":event,"body":body}),
            ))
        }
        PullAction::Merge {
            number,
            method,
            sha,
        } => {
            let number = pull_number(Some(*number))?;
            if !matches!(method.as_str(), "merge" | "squash" | "rebase") {
                return invalid("Choose merge, squash or rebase.");
            }
            if sha.len() != 40 || !sha.bytes().all(|b| b.is_ascii_hexdigit()) {
                return invalid("Reload the pull request before merging.");
            }
            Ok((
                reqwest::Method::PUT,
                format!("{base_path}/pulls/{number}/merge"),
                json!({"merge_method":method,"sha":sha}),
            ))
        }
    }
}

fn valid_component(value: &str) -> bool {
    !value.is_empty()
        && !matches!(value, "." | "..")
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

pub fn parse_remote(remote: &str) -> Option<(String, String)> {
    let path = remote
        .strip_prefix("git@github.com:")
        .or_else(|| remote.strip_prefix("https://github.com/"))
        .or_else(|| remote.strip_prefix("ssh://git@github.com/"))?;
    let (owner, repo) = path
        .trim_end_matches('/')
        .trim_end_matches(".git")
        .split_once('/')?;
    (valid_component(owner) && valid_component(repo)).then(|| (owner.into(), repo.into()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn expiring_tokens_keep_what_renewal_needs() {
        let response = json!({
            "access_token": "ghu_new",
            "expires_in": 28800,
            "refresh_token": "ghr_new",
            "refresh_token_expires_in": 15897600,
            "token_type": "bearer",
        });
        let credential = Credential::from_response(&response, "Iv23client", 1_000).unwrap();
        assert_eq!(credential.access_token, "ghu_new");
        assert_eq!(credential.refresh_token.as_deref(), Some("ghr_new"));
        assert_eq!(credential.expires_at, Some(29_800));
        assert_eq!(credential.client_id.as_deref(), Some("Iv23client"));
        assert!(!credential.due(29_800 - RENEW_MARGIN - 1));
        assert!(credential.due(29_800 - RENEW_MARGIN));
        // The vault entry round-trips.
        let stored = serde_json::to_string(&credential).unwrap();
        assert_eq!(Credential::parse(&stored), credential);
    }

    #[test]
    fn lasting_and_legacy_tokens_are_never_renewed() {
        let lasting =
            Credential::from_response(&json!({"access_token": "gho_x"}), "Ov23client", 5).unwrap();
        assert_eq!(
            serde_json::to_string(&lasting).unwrap(),
            r#"{"access_token":"gho_x"}"#
        );
        assert!(!lasting.renewable() && !lasting.due(u64::MAX - RENEW_MARGIN));
        // Earlier versions stored the bare token.
        let legacy = Credential::parse("gho_legacy");
        assert_eq!(legacy.access_token, "gho_legacy");
        assert!(!legacy.renewable());
        // Refusals carry no access token.
        assert!(
            Credential::from_response(&json!({"error": "bad_refresh_token"}), "c", 0).is_none()
        );
    }
    #[test]
    fn github_remote_detection_is_host_specific() {
        assert_eq!(
            parse_remote("git@github.com:cat/kitten.git"),
            Some(("cat".into(), "kitten".into()))
        );
        assert!(parse_remote("https://github.com.evil.test/cat/kitten").is_none());
        assert!(parse_remote("https://github.com/cat/../kitten").is_none());
    }

    #[test]
    fn commit_info_reads_avatar_and_verification() {
        let verified = serde_json::json!({
            "author": {"avatar_url": "https://avatars.githubusercontent.com/u/1?v=4"},
            "commit": {"verification": {"verified": true, "reason": "valid"}}
        });
        assert_eq!(
            commit_github_info(&verified),
            CommitGitHub {
                avatar_url: Some("https://avatars.githubusercontent.com/u/1?v=4".into()),
                verified: true
            }
        );
        let unsigned = serde_json::json!({
            "author": {"avatar_url": "https://evil.example/a.png"},
            "commit": {"verification": {"verified": false, "reason": "unsigned"}}
        });
        assert_eq!(
            commit_github_info(&unsigned),
            CommitGitHub {
                avatar_url: None,
                verified: false
            }
        );
    }

    #[test]
    fn author_avatars_keep_only_github_avatar_urls() {
        let commits = serde_json::json!([
            {"commit": {"author": {"email": "Cat@Example.com"}},
             "author": {"avatar_url": "https://avatars.githubusercontent.com/u/1?v=4"}},
            {"commit": {"author": {"email": "cat@example.com"}},
             "author": {"avatar_url": "https://avatars.githubusercontent.com/u/2?v=4"}},
            {"commit": {"author": {"email": "evil@example.com"}},
             "author": {"avatar_url": "https://evil.example/avatar.png"}},
            {"commit": {"author": {"email": "ghost@example.com"}}, "author": null}
        ]);
        let avatars = author_avatar_map(&commits);
        assert_eq!(avatars.len(), 1);
        assert_eq!(
            avatars["cat@example.com"],
            "https://avatars.githubusercontent.com/u/1?v=4"
        );
    }

    #[test]
    fn read_paths_are_allowlisted_and_validated() {
        let pull = read_path("pull", 1, Some("cat"), Some("kitten"), Some(7)).unwrap();
        assert_eq!(pull, "/repos/cat/kitten/pulls/7");
        assert_eq!(
            read_path("pull_files", 2, Some("cat"), Some("kitten"), Some(7)).unwrap(),
            "/repos/cat/kitten/pulls/7/files?per_page=100&page=2"
        );
        assert_eq!(
            read_path("repo", 1, Some("cat"), Some("kitten"), None).unwrap(),
            "/repos/cat/kitten"
        );
        assert!(read_path("pull", 1, Some("cat"), Some("kitten"), None).is_err());
        assert!(read_path("pull", 1, Some("cat"), Some("kitten"), Some(0)).is_err());
        assert!(read_path("pull", 1, Some("../x"), Some("kitten"), Some(1)).is_err());
        assert!(read_path("issues", 1, Some("cat"), Some("kitten"), None).is_err());
    }

    #[test]
    fn writes_build_exact_requests() {
        let create = PullAction::Create {
            title: "  Add gates ".into(),
            body: "Why".into(),
            head: "feature/gates".into(),
            base: "main".into(),
            draft: true,
        };
        let (method, path, body) = write_plan("cat", "kitten", &create).unwrap();
        assert_eq!(method, reqwest::Method::POST);
        assert_eq!(path, "/repos/cat/kitten/pulls");
        assert_eq!(
            body,
            json!({"title":"Add gates","body":"Why","head":"feature/gates","base":"main","draft":true})
        );

        let review = PullAction::Review {
            number: 7,
            event: "APPROVE".into(),
            body: String::new(),
        };
        let (_, path, body) = write_plan("cat", "kitten", &review).unwrap();
        assert_eq!(path, "/repos/cat/kitten/pulls/7/reviews");
        assert_eq!(body, json!({"event":"APPROVE","body":""}));

        let sha = "a".repeat(40);
        let merge = PullAction::Merge {
            number: 7,
            method: "squash".into(),
            sha: sha.clone(),
        };
        let (method, path, body) = write_plan("cat", "kitten", &merge).unwrap();
        assert_eq!(method, reqwest::Method::PUT);
        assert_eq!(path, "/repos/cat/kitten/pulls/7/merge");
        assert_eq!(body, json!({"merge_method":"squash","sha":sha}));
    }

    #[test]
    fn writes_reject_invalid_input() {
        let create = |title: &str, head: &str, base: &str| PullAction::Create {
            title: title.into(),
            body: String::new(),
            head: head.into(),
            base: base.into(),
            draft: false,
        };
        for action in [
            create(" ", "feature", "main"),
            create("Title", "main", "main"),
            create("Title", "-x", "main"),
            create("Title", "a..b", "main"),
            create("Title", "has space", "main"),
            create("Title", "feature", ""),
            create(&"t".repeat(257), "feature", "main"),
            PullAction::Review {
                number: 7,
                event: "COMMENT".into(),
                body: "  ".into(),
            },
            PullAction::Review {
                number: 7,
                event: "DISMISS".into(),
                body: "x".into(),
            },
            PullAction::Review {
                number: 0,
                event: "APPROVE".into(),
                body: String::new(),
            },
            PullAction::Merge {
                number: 7,
                method: "octopus".into(),
                sha: "a".repeat(40),
            },
            PullAction::Merge {
                number: 7,
                method: "merge".into(),
                sha: "main".into(),
            },
        ] {
            assert!(write_plan("cat", "kitten", &action).is_err(), "{action:?}");
        }
        assert!(write_plan("cat", "..", &create("Title", "feature", "main")).is_err());
    }
}
