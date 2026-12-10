//! GitHub API credentials are independent from Git's SSH/HTTPS credentials.
use crate::git::{AppError, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{Mutex, RwLock};

mod comments;
mod releases;
mod security;
pub use comments::{CommentAction, Talk};
pub use releases::ReleaseAction;
pub use security::Security;

const DEFAULT_TOKEN_SERVICE: &str = "dev.gitkitten.desktop";
pub const DEFAULT_HOST: &str = "github.com";

/// The GitHub server signed in to: github.com, or a GitHub Enterprise Server
/// host from Settings. Empty means github.com.
static HOST: RwLock<String> = RwLock::new(String::new());
/// The vault service follows the app identifier, so a side-by-side local test
/// build keeps its own sign-in instead of sharing the production token.
static TOKEN_SERVICE: RwLock<String> = RwLock::new(String::new());

pub fn set_token_service(identifier: &str) {
    if let Ok(mut current) = TOKEN_SERVICE.write() {
        *current = identifier.to_owned();
    }
}
fn token_service() -> String {
    let service = TOKEN_SERVICE.read().map(|s| s.clone()).unwrap_or_default();
    if service.is_empty() {
        DEFAULT_TOKEN_SERVICE.into()
    } else {
        service
    }
}

pub fn host() -> String {
    let host = HOST.read().map(|host| host.clone()).unwrap_or_default();
    if host.is_empty() {
        DEFAULT_HOST.into()
    } else {
        host
    }
}
pub fn set_host(host: &str) {
    if let Ok(mut current) = HOST.write() {
        *current = host.to_owned();
    }
}
/// A server's REST API root: Enterprise Server serves it under `/api/v3`.
fn api_base(host: &str) -> String {
    if host == DEFAULT_HOST {
        "https://api.github.com".into()
    } else {
        format!("https://{host}/api/v3")
    }
}
fn graphql_url(host: &str) -> String {
    if host == DEFAULT_HOST {
        "https://api.github.com/graphql".into()
    } else {
        format!("https://{host}/api/graphql")
    }
}
/// Accept `github.example.com` or a pasted `https://github.example.com/`;
/// anything with a path, credentials or another scheme is refused.
pub fn normalize_host(input: &str) -> Result<String> {
    let trimmed = input.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Ok(DEFAULT_HOST.into());
    }
    let bare = trimmed.strip_prefix("https://").unwrap_or(trimmed);
    let invalid = || {
        AppError::new(
            "invalid_request",
            "Enter a server name such as github.example.com.",
        )
    };
    let url = url::Url::parse(&format!("https://{bare}/")).map_err(|_| invalid())?;
    let host = url.host_str().ok_or_else(invalid)?.to_ascii_lowercase();
    if url.path() != "/"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || bare.contains(['/', '@', '?', '#'])
        || !host.contains('.')
    {
        return Err(invalid());
    }
    Ok(match url.port() {
        Some(port) => format!("{host}:{port}"),
        None => host,
    })
}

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

/// The shared HTTP client. Building one reads the trusted certificates, and only a
/// shared one can use an open connection again.
fn client() -> reqwest::Client {
    use std::time::{Duration, Instant};
    /// It keeps the system's proxy settings from when it was built.
    const LIFETIME: Duration = Duration::from_secs(600);
    static SHARED: Mutex<Option<(Instant, reqwest::Client)>> = Mutex::new(None);
    let mut shared = SHARED.lock().unwrap_or_else(|error| error.into_inner());
    if let Some((built, client)) = shared.as_ref() {
        if built.elapsed() < LIFETIME {
            return client.clone();
        }
    }
    let client = reqwest::Client::builder()
        .user_agent("GitKitten/0.1.0")
        .timeout(Duration::from_secs(30))
        // Shorter than servers keep them, so a request never meets one being closed.
        .pool_idle_timeout(Duration::from_secs(30))
        .build()
        .expect("valid HTTP client");
    *shared = Some((Instant::now(), client.clone()));
    client
}
fn vault() -> Result<keyring::Entry> {
    // Each server keeps its own token; github.com keeps the original entry.
    keyring::Entry::new(&token_service(), &host()).map_err(|e| AppError::new("credential_vault", e))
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

/// GitHub's answer when the API limit is used up: 403 or 429 with no requests
/// remaining, or a `retry-after` for secondary limits. Says when to try again.
fn rate_limit_message(
    status: u16,
    remaining: Option<&str>,
    reset: Option<&str>,
    retry_after: Option<&str>,
    now: u64,
) -> Option<String> {
    if !matches!(status, 403 | 429) {
        return None;
    }
    let wait = if let Some(seconds) = retry_after.and_then(|value| value.trim().parse::<u64>().ok())
    {
        seconds
    } else if remaining.map(str::trim) == Some("0") {
        reset
            .and_then(|value| value.trim().parse::<u64>().ok())
            .map_or(0, |at| at.saturating_sub(now))
    } else {
        return None;
    };
    let minutes = wait.div_ceil(60);
    Some(match minutes {
        0 | 1 => "GitHub's request limit is used up for now. Try again in a minute.".into(),
        _ => format!("GitHub's request limit is used up for now. Try again in {minutes} minutes."),
    })
}

async fn read_response(response: reqwest::Response) -> Result<Value> {
    let status = response.status();
    let header = |name: &str| {
        response
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .map(str::to_owned)
    };
    if let Some(message) = rate_limit_message(
        status.as_u16(),
        header("x-ratelimit-remaining").as_deref(),
        header("x-ratelimit-reset").as_deref(),
        header("retry-after").as_deref(),
        now(),
    ) {
        return Err(AppError::new("github_rate_limit", message));
    }
    let body = response
        .bytes()
        .await
        .map_err(|e| AppError::new("github_response", e))?;
    // Some writes, such as re-running a workflow, can answer without a body.
    if status.is_success() && body.is_empty() {
        return Ok(Value::Null);
    }
    let value: Value =
        serde_json::from_slice(&body).map_err(|e| AppError::new("github_response", e))?;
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

/// Request organisation access in the same authorization as repository access.
/// GitHub still enforces organisation OAuth restrictions and SAML authorization.
fn device_login_request(client_id: &str) -> reqwest::RequestBuilder {
    client()
        .post(format!("https://{}/login/device/code", host()))
        .header("Accept", "application/json")
        .json(&json!({"client_id":client_id,"scope":"repo read:user read:org"}))
}

impl GitHub {
    pub async fn begin(&self, client_id: String) -> Result<DeviceLogin> {
        if client_id.trim().is_empty() {
            return Err(AppError::new(
                "github_setup",
                "GitHub sign-in is not configured in this build. Set GITKITTEN_GITHUB_CLIENT_ID when building GitKitten. See the README for the one-time app setup.",
            ));
        }
        let response = device_login_request(&client_id)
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
        let response = client().post(format!("https://{}/login/oauth/access_token", host())).header("Accept", "application/json")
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
        number: Option<u64>,
    ) -> Result<Value> {
        let path = read_path(resource, page, owner, repo, number)?;
        let mut value = self
            .send(client().get(format!("{}{path}", api_base(&host()))))
            .await?;
        if resource == "user" {
            let url = value["avatar_url"].as_str().map(str::to_owned);
            value["avatar_url"] = match url {
                Some(url) => self.avatar(&url).await.map_or(Value::Null, Value::String),
                None => Value::Null,
            };
        }
        Ok(value)
    }
    /// Fixed read-only endpoints, using the signed-in host and normal vault lifecycle.
    pub async fn branch_policy(&self, owner: &str, repo: &str, branch: &str) -> Result<Value> {
        if branch == ".."
            || branch.contains("..")
            || branch.contains("@{")
            || branch.contains([' ', '~', '^', ':', '?', '*', '[', '\\'])
            || branch.starts_with('/')
            || branch.ends_with('/')
            || branch.is_empty()
            || branch.len() > 1024
            || branch.starts_with('-')
            || branch.chars().any(char::is_control)
        {
            return Err(AppError::new("invalid_request", "Choose a branch name."));
        }
        let path = repo_path(Some(owner), Some(repo))?;
        let branch: String = url::form_urlencoded::byte_serialize(branch.as_bytes()).collect();
        let base = api_base(&host());
        let details = self
            .send(client().get(format!("{base}{path}/branches/{branch}")))
            .await;
        let rules = self
            .send(client().get(format!("{base}{path}/rules/branches/{branch}?per_page=100")))
            .await;
        if let (Err(error), Err(_)) = (&details, &rules) {
            return Err(AppError::new(&error.code, &error.message));
        }
        let rule_list = rules.as_ref().ok().and_then(Value::as_array);
        let protected = if rule_list.is_some_and(|rules| !rules.is_empty()) {
            Some(true)
        } else {
            details
                .as_ref()
                .ok()
                .and_then(|value| value["protected"].as_bool())
        };
        let summaries = rule_list
            .into_iter()
            .flatten()
            .filter_map(|rule| rule["type"].as_str())
            .collect::<Vec<_>>();
        Ok(
            json!({ "protected": protected, "rules": summaries, "rulesAvailable": rules.is_ok(), "rulesTruncated": summaries.len() == 100 }),
        )
    }

    /// The open pull request from one of the repository's own branches, or null.
    pub async fn branch_pull(&self, owner: &str, repo: &str, branch: &str) -> Result<Value> {
        let path = branch_pull_path(owner, repo, branch)?;
        let mut pulls = self
            .send(client().get(format!("{}{path}", api_base(&host()))))
            .await?;
        Ok(pulls.get_mut(0).map_or(Value::Null, Value::take))
    }

    /// An avatar the app can show. github.com avatars load directly; the app's
    /// content policy cannot name an Enterprise server, so its avatars are
    /// downloaded here and returned as small `data:` URLs, cached per URL.
    async fn avatar(&self, url: &str) -> Option<String> {
        if !is_avatar_url(url) {
            return None;
        }
        if host() == DEFAULT_HOST {
            return Some(url.to_owned());
        }
        if let Some(cached) = AVATARS.lock().ok()?.get(url) {
            return cached.clone();
        }
        let data = self.download_avatar(url).await;
        AVATARS.lock().ok()?.insert(url.to_owned(), data.clone());
        data
    }
    async fn download_avatar(&self, url: &str) -> Option<String> {
        use base64::Engine;
        let credential = load().ok()?;
        let response = authorized(client().get(url), &credential.access_token)
            .await
            .ok()?;
        let kind = response
            .headers()
            .get("content-type")?
            .to_str()
            .ok()?
            .split(';')
            .next()?
            .trim()
            .to_owned();
        if !response.status().is_success()
            || !matches!(
                kind.as_str(),
                "image/png" | "image/jpeg" | "image/gif" | "image/webp"
            )
        {
            return None;
        }
        let bytes = response.bytes().await.ok()?;
        (bytes.len() <= AVATAR_LIMIT).then(|| {
            format!(
                "data:{kind};base64,{}",
                base64::engine::general_purpose::STANDARD.encode(&bytes)
            )
        })
    }

    /// CI results for a commit: check runs and commit statuses together.
    pub async fn checks(&self, owner: &str, repo: &str, sha: &str) -> Result<Vec<Check>> {
        crate::git::validate_oid(sha)?;
        let path = repo_path(Some(owner), Some(repo))?;
        let base = api_base(&host());
        let runs = self
            .send(client().get(format!(
                "{base}{path}/commits/{sha}/check-runs?per_page=100"
            )))
            .await?;
        let statuses = self
            .send(client().get(format!("{base}{path}/commits/{sha}/status")))
            .await?;
        Ok(collect_checks(&runs, &statuses))
    }

    /// Create a repository on the signed-in account for publishing a local one.
    pub async fn create_repository(
        &self,
        name: &str,
        description: &str,
        private: bool,
    ) -> Result<CreatedRepository> {
        let name = name.trim();
        if !valid_component(name) || name.len() > 100 {
            return Err(AppError::new(
                "invalid_request",
                "Use letters, numbers, dots, hyphens and underscores for the name.",
            ));
        }
        if description.chars().count() > 350 || description.chars().any(char::is_control) {
            return Err(AppError::new(
                "invalid_request",
                "Keep the description to one line of up to 350 characters.",
            ));
        }
        let value = self
            .send(
                client()
                    .post(format!("{}/user/repos", api_base(&host())))
                    .json(&json!({"name":name,"description":description,"private":private,"auto_init":false})),
            )
            .await?;
        created_repository(&value)
    }

    /// What GitHub knows about one commit: its author's avatar and whether
    /// GitHub verified its signature.
    pub async fn commit_github(&self, owner: &str, repo: &str, oid: &str) -> Result<CommitGitHub> {
        crate::git::validate_oid(oid)?;
        let path = repo_path(Some(owner), Some(repo))?;
        let value = self
            .send(client().get(format!("{}{path}/commits/{oid}", api_base(&host()))))
            .await?;
        let mut info = commit_github_info(&value);
        if let Some(url) = info.avatar_url.take() {
            info.avatar_url = self.avatar(&url).await;
        }
        Ok(info)
    }

    /// Avatars for commit authors, keyed by lower-case commit email, from one page
    /// of commits: those reachable from `from`, or the default branch's latest.
    /// Only GitHub avatar URLs are kept.
    pub async fn author_avatars(
        &self,
        owner: &str,
        repo: &str,
        from: Option<&str>,
    ) -> Result<std::collections::HashMap<String, String>> {
        let path = author_commits_path(owner, repo, from)?;
        let value = self
            .send(client().get(format!("{}{path}", api_base(&host()))))
            .await?;
        let mut avatars = author_avatar_map(&value);
        if host() != DEFAULT_HOST {
            for url in avatars.values_mut() {
                *url = self.avatar(url).await.unwrap_or_default();
            }
            avatars.retain(|_, url| !url.is_empty());
        }
        Ok(avatars)
    }

    /// Fall back to a public profile email when a commit has no linked account.
    /// Search is bounded and a profile must confirm the exact email before use.
    pub async fn author_avatar(&self, email: &str) -> Result<Option<String>> {
        let query = author_email_query(email)?;
        let value = self
            .send(
                client()
                    .get(format!("{}/search/users", api_base(&host())))
                    .query(&[("q", query.as_str()), ("per_page", "2")]),
            )
            .await?;
        if value["incomplete_results"].as_bool() == Some(true) {
            return Err(AppError::new(
                "github_response",
                "GitHub's author search was incomplete.",
            ));
        }
        // Ambiguous search results must not put someone else's face on a commit.
        let Some(items) = value["items"].as_array().filter(|items| items.len() == 1) else {
            return Ok(None);
        };
        let Some(login) = items[0]["login"]
            .as_str()
            .filter(|login| valid_component(login))
        else {
            return Ok(None);
        };
        let profile = self
            .send(client().get(format!("{}/users/{login}", api_base(&host()))))
            .await?;
        match profile_avatar(&profile, email) {
            Some(url) => Ok(self.avatar(url).await),
            None => Ok(None),
        }
    }

    /// Create, review or merge a pull request. Only these three writes exist.
    pub async fn write(&self, owner: &str, repo: &str, action: PullAction) -> Result<Value> {
        if let PullAction::Draft { number, draft } = action {
            return self.set_draft(owner, repo, number, draft).await;
        }
        // GitHub offers these only through GraphQL: fixed mutations, given the
        // pull request's ID.
        if let Some((number, query, mut variables)) = graphql_plan(&action)? {
            variables["id"] = Value::String(self.pull_node_id(owner, repo, number).await?);
            let value = self
                .send(
                    client()
                        .post(graphql_url(&host()))
                        .json(&json!({"query":query,"variables":variables})),
                )
                .await?;
            return graphql_result(value);
        }
        let (method, path, body) = write_plan(owner, repo, &action)?;
        self.send(
            client()
                .request(method, format!("{}{path}", api_base(&host())))
                .json(&body),
        )
        .await
    }

    /// Mark a pull request ready for review, or a draft again. The REST API
    /// cannot, so this sends one of two fixed GraphQL mutations.
    async fn set_draft(&self, owner: &str, repo: &str, number: u32, draft: bool) -> Result<Value> {
        let id = self.pull_node_id(owner, repo, number).await?;
        let value = self
            .send(
                client()
                    .post(graphql_url(&host()))
                    .json(&draft_mutation(&id, draft)),
            )
            .await?;
        graphql_result(value)
    }

    /// The GraphQL ID of a pull request, which its mutations need.
    async fn pull_node_id(&self, owner: &str, repo: &str, number: u32) -> Result<String> {
        let pull = self
            .get("pull", 1, Some(owner), Some(repo), Some(u64::from(number)))
            .await?;
        pull["node_id"].as_str().map(str::to_owned).ok_or_else(|| {
            AppError::new(
                "github_response",
                "GitHub did not identify this pull request.",
            )
        })
    }

    /// The files of a pull request the signed-in person marked as viewed, and those
    /// that changed since. One fixed query, read in pages up to GitHub's file limit.
    pub async fn viewed_files(&self, owner: &str, repo: &str, number: u32) -> Result<Value> {
        repo_path(Some(owner), Some(repo))?;
        pull_number(Some(u64::from(number)))?;
        let mut viewed = vec![];
        let mut dismissed = vec![];
        let mut after = Value::Null;
        for _ in 0..VIEWED_PAGES {
            let value = self
                .send(client().post(graphql_url(&host())).json(&json!({
                    "query": VIEWED_QUERY,
                    "variables": {"owner":owner,"repo":repo,"number":number,"after":after},
                })))
                .await?;
            let files = &graphql_result(value)?["repository"]["pullRequest"]["files"];
            let (more, next) = viewed_page(files, &mut viewed, &mut dismissed);
            if !more {
                return Ok(json!({"viewed":viewed,"dismissed":dismissed,"complete":true}));
            }
            after = next;
        }
        Ok(json!({"viewed":viewed,"dismissed":dismissed,"complete":false}))
    }

    /// Search one repository's issues by words, label and assignee.
    pub async fn search_issues(
        &self,
        owner: &str,
        repo: &str,
        filter: &IssueFilter,
        page: u32,
    ) -> Result<Value> {
        let url = search_url(&issue_query(owner, repo, filter)?, page, 50)?;
        self.send(client().get(url)).await
    }

    /// Search one repository's pull requests by words, author and review requests.
    pub async fn search_pulls(
        &self,
        owner: &str,
        repo: &str,
        filter: &PullFilter,
        page: u32,
    ) -> Result<Value> {
        let url = search_url(&pull_query(owner, repo, filter)?, page, 50)?;
        self.send(client().get(url)).await
    }

    /// Open pull requests waiting for the account's review, and its own whose
    /// checks failed, in every repository it can see.
    pub async fn alerts(&self) -> Result<Alerts> {
        let find = |query: &'static str| async move {
            let value = self.send(client().get(search_url(query, 1, 50)?)).await?;
            Ok::<_, AppError>(alert_items(&value))
        };
        Ok(Alerts {
            reviews: find("is:open is:pr archived:false review-requested:@me").await?,
            failing: find("is:open is:pr archived:false author:@me status:failure").await?,
        })
    }

    /// Pull requests and issues waiting for the signed-in person: review requests,
    /// their own pull requests that failed checks or need changes, mentions and
    /// assignments. Read only when the inbox is opened, never polled.
    pub async fn inbox(&self) -> Result<Inbox> {
        let find = |query: &'static str| async move {
            let value = self
                .send(client().get(search_url(query, 1, INBOX_SIZE)?))
                .await?;
            Ok::<_, AppError>(inbox_items(&value))
        };
        let [reviews, failing, changes, mentions, assigned] = INBOX_QUERIES;
        Ok(Inbox {
            reviews: find(reviews).await?,
            failing: find(failing).await?,
            changes: find(changes).await?,
            mentions: find(mentions).await?,
            assigned: find(assigned).await?,
        })
    }

    /// How many commits the base branch has that the pull request's head lacks.
    pub async fn behind(&self, owner: &str, repo: &str, base: &str, head: &str) -> Result<u64> {
        let path = behind_path(owner, repo, base, head)?;
        let value = self
            .send(client().get(format!("{}{path}", api_base(&host()))))
            .await?;
        Ok(value["behind_by"].as_u64().unwrap_or(0))
    }

    /// The latest workflow runs an account started in a repository.
    pub async fn started_runs(&self, owner: &str, repo: &str, login: &str) -> Result<Vec<Run>> {
        let url = started_runs_path(owner, repo, login)?;
        let value = self
            .send(client().get(format!("{}{url}", api_base(&host()))))
            .await?;
        Ok(run_items(&value))
    }

    /// Create, comment on, label, assign, close or reopen an issue.
    pub async fn write_issue(&self, owner: &str, repo: &str, action: IssueAction) -> Result<Value> {
        let (method, path, body) = issue_plan(owner, repo, &action)?;
        self.send(
            client()
                .request(method, format!("{}{path}", api_base(&host())))
                .json(&body),
        )
        .await
    }

    /// Re-run or cancel a workflow run.
    pub async fn write_run(&self, owner: &str, repo: &str, action: RunAction) -> Result<Value> {
        let path = run_path(owner, repo, &action)?;
        let mut request = client().post(format!("{}{path}", api_base(&host())));
        if let Some(body) = run_body(&action)? {
            request = request.json(&body);
        }
        self.send(request).await
    }

    /// A workflow's file on a branch, which says how it can be started. `None`
    /// when the branch does not have it.
    pub async fn workflow_file(
        &self,
        owner: &str,
        repo: &str,
        file: &str,
        branch: &str,
    ) -> Result<Option<String>> {
        let path = workflow_file_path(owner, repo, file)?;
        check_branch(branch)?;
        let response = self
            .send_raw(
                client()
                    .get(format!("{}{path}", api_base(&host())))
                    .query(&[("ref", format!("refs/heads/{branch}"))]),
            )
            .await?;
        if response.status().as_u16() == 404 {
            return Ok(None);
        }
        Ok(workflow_text(&read_response(response).await?))
    }

    /// The text of one of GitHub's .gitignore or licence templates.
    pub async fn template(&self, resource: &str, name: &str) -> Result<String> {
        let path = template_path(resource, name)?;
        let value = self
            .send(client().get(format!("{}{path}", api_base(&host()))))
            .await?;
        let field = if resource == "licenses" {
            "body"
        } else {
            "source"
        };
        value[field]
            .as_str()
            .map(str::to_owned)
            .ok_or_else(|| AppError::new("github_template", "GitHub has no such template."))
    }

    /// The end of one job's log, where a failure is reported. GitHub redirects
    /// to a short-lived download on another host; the HTTP client drops the
    /// account's token when it follows a redirect to a different host.
    pub async fn job_log(&self, owner: &str, repo: &str, job: u64) -> Result<JobLog> {
        let path = job_log_path(owner, repo, job)?;
        let request = client()
            .get(format!("{}{path}", api_base(&host())))
            .timeout(std::time::Duration::from_secs(120));
        let mut response = self.send_raw(request).await?;
        match response.status().as_u16() {
            200 => {}
            404 => {
                return Err(AppError::new(
                    "github_log",
                    "This job has no log yet. Try again when it has finished.",
                ))
            }
            410 => {
                return Err(AppError::new(
                    "github_log",
                    "GitHub no longer keeps this job's log.",
                ))
            }
            _ => {
                read_response(response).await?;
                return Err(AppError::new(
                    "github_log",
                    "GitHub did not return this job's log.",
                ));
            }
        }
        let mut tail = LogTail::default();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|e| AppError::new("network", e))?
        {
            tail.push(&chunk)?;
        }
        Ok(tail.finish())
    }

    async fn send(&self, request: reqwest::RequestBuilder) -> Result<Value> {
        read_response(self.send_raw(request).await?).await
    }

    /// Send an API request, renewing the access token first when it is about
    /// to expire. A 401 means GitHub did not act on the request, so it is
    /// retried once after renewing, which also covers a wrong system clock.
    async fn send_raw(&self, request: reqwest::RequestBuilder) -> Result<reqwest::Response> {
        let mut credential = load()?;
        if credential.due(now()) {
            credential = self.renew(&credential).await?;
        }
        let retry = request.try_clone();
        let response = authorized(request, &credential.access_token).await?;
        if response.status() == reqwest::StatusCode::UNAUTHORIZED && credential.renewable() {
            if let Some(retry) = retry {
                let renewed = self.renew(&credential).await?;
                return authorized(retry, &renewed.access_token).await;
            }
        }
        Ok(response)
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
            .post(format!("https://{}/login/oauth/access_token", host()))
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
fn branch_pull_path(owner: &str, repo: &str, branch: &str) -> Result<String> {
    let path = repo_path(Some(owner), Some(repo))?;
    if !valid_branch(branch) {
        return Err(AppError::new("invalid_request", "Choose a branch name."));
    }
    let head: String =
        url::form_urlencoded::byte_serialize(format!("{owner}:{branch}").as_bytes()).collect();
    Ok(format!(
        "{path}/pulls?state=open&sort=updated&direction=desc&per_page=1&head={head}"
    ))
}
fn pull_number(number: Option<u64>) -> Result<u64> {
    positive(number, "Choose a pull request.")
}
fn positive(number: Option<u64>, message: &str) -> Result<u64> {
    number
        .filter(|number| *number > 0)
        .ok_or_else(|| AppError::new("invalid_request", message))
}

fn read_path(
    resource: &str,
    page: u32,
    owner: Option<&str>,
    repo: Option<&str>,
    // Workflow run IDs do not fit in 32 bits.
    number: Option<u64>,
) -> Result<String> {
    let page = page.clamp(1, 10000);
    Ok(match resource {
        "user" => "/user".to_string(),
        "repos" => format!(
            "/user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page=50&page={page}"
        ),
        "repo" => repo_path(owner, repo)?,
        "gitignores" => "/gitignore/templates".to_string(),
        "licenses" => "/licenses".to_string(),
        "pulls" | "pulls_closed" => format!(
            "{}/pulls?state={}&sort=updated&direction=desc&per_page=50&page={page}",
            repo_path(owner, repo)?,
            if resource == "pulls" {
                "open"
            } else {
                "closed"
            }
        ),
        "labels" | "assignees" => format!(
            "{}/{resource}?per_page=100&page={page}",
            repo_path(owner, repo)?
        ),
        "pull" => format!("{}/pulls/{}", repo_path(owner, repo)?, pull_number(number)?),
        "pull_files" => format!(
            "{}/pulls/{}/files?per_page=100&page={page}",
            repo_path(owner, repo)?,
            pull_number(number)?
        ),
        "pull_reviews" => format!(
            "{}/pulls/{}/reviews?per_page=100&page={page}",
            repo_path(owner, repo)?,
            pull_number(number)?
        ),
        "pull_comments" => format!(
            "{}/pulls/{}/comments?per_page=100&page={page}",
            repo_path(owner, repo)?,
            pull_number(number)?
        ),
        // GitHub lists pull requests as issues too; the frontend leaves them out.
        "issues" | "issues_closed" => format!(
            "{}/issues?state={}&sort=updated&per_page=50&page={page}",
            repo_path(owner, repo)?,
            if resource == "issues" {
                "open"
            } else {
                "closed"
            }
        ),
        "issue" => format!(
            "{}/issues/{}",
            repo_path(owner, repo)?,
            positive(number, "Choose an issue.")?
        ),
        "issue_comments" => format!(
            "{}/issues/{}/comments?per_page=100&page={page}",
            repo_path(owner, repo)?,
            positive(number, "Choose an issue.")?
        ),
        "runs" => format!(
            "{}/actions/runs?per_page=50&page={page}",
            repo_path(owner, repo)?
        ),
        "releases" => format!(
            "{}/releases?per_page=50&page={page}",
            repo_path(owner, repo)?
        ),
        "workflows" => format!(
            "{}/actions/workflows?per_page=100&page={page}",
            repo_path(owner, repo)?
        ),
        "run_jobs" => format!(
            "{}/actions/runs/{}/jobs?filter=latest&per_page=100&page={page}",
            repo_path(owner, repo)?,
            positive(number, "Choose a workflow run.")?
        ),
        _ => {
            return Err(AppError::new(
                "invalid_request",
                "Unsupported GitHub resource",
            ))
        }
    })
}

static AVATARS: Mutex<std::collections::BTreeMap<String, Option<String>>> =
    Mutex::new(std::collections::BTreeMap::new());
const AVATAR_LIMIT: usize = 256 * 1024;

/// One CI result, from a check run or a commit status.
#[derive(Debug, Serialize, PartialEq)]
pub struct Check {
    name: String,
    /// `success`, `failure`, `pending`, `neutral` or `skipped`.
    state: &'static str,
    url: Option<String>,
    /// When it ran. Commit statuses do not say.
    started_at: Option<String>,
    completed_at: Option<String>,
}

fn collect_checks(runs: &Value, statuses: &Value) -> Vec<Check> {
    let link = |value: &Value| {
        value
            .as_str()
            .filter(|url| url.starts_with("https://"))
            .map(str::to_owned)
    };
    let mut checks: Vec<Check> = runs["check_runs"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|run| Check {
            name: run["name"].as_str().unwrap_or("Check").to_owned(),
            state: if run["status"].as_str() != Some("completed") {
                "pending"
            } else {
                match run["conclusion"].as_str() {
                    Some("success") => "success",
                    Some("neutral") => "neutral",
                    Some("skipped") => "skipped",
                    _ => "failure",
                }
            },
            url: link(&run["html_url"]),
            started_at: run["started_at"].as_str().map(str::to_owned),
            completed_at: run["completed_at"].as_str().map(str::to_owned),
        })
        .collect();
    checks.extend(
        statuses["statuses"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|status| Check {
                name: status["context"].as_str().unwrap_or("Status").to_owned(),
                state: match status["state"].as_str() {
                    Some("success") => "success",
                    Some("pending") => "pending",
                    _ => "failure",
                },
                url: link(&status["target_url"]),
                started_at: None,
                completed_at: None,
            }),
    );
    checks
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CreatedRepository {
    full_name: String,
    clone_url: String,
    html_url: String,
}
fn created_repository(value: &Value) -> Result<CreatedRepository> {
    let text = |key: &str| value[key].as_str().map(str::to_owned);
    match (text("full_name"), text("clone_url"), text("html_url")) {
        (Some(full_name), Some(clone_url), Some(html_url)) if clone_url.starts_with("https://") => {
            Ok(CreatedRepository {
                full_name,
                clone_url,
                html_url,
            })
        }
        _ => Err(AppError::new(
            "github_response",
            "GitHub did not return the new repository.",
        )),
    }
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CommitGitHub {
    /// The author's account, when GitHub links the commit to one.
    login: Option<String>,
    avatar_url: Option<String>,
    verified: bool,
}

fn commit_github_info(commit: &Value) -> CommitGitHub {
    CommitGitHub {
        login: commit["author"]["login"]
            .as_str()
            .filter(|login| valid_component(login))
            .map(str::to_owned),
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
    is_avatar_url_for(url, &host())
}
/// github.com avatars, or an Enterprise Server's own (`<host>/avatars/...`).
fn is_avatar_url_for(url: &str, host: &str) -> bool {
    url::Url::parse(url).is_ok_and(|url| {
        let at = |name: &str| {
            url.host_str().is_some_and(|server| {
                let full = match url.port() {
                    Some(port) => format!("{server}:{port}"),
                    None => server.to_owned(),
                };
                full == name
            })
        };
        url.scheme() == "https"
            && url.username().is_empty()
            && (at("avatars.githubusercontent.com")
                || (host != DEFAULT_HOST
                    && (at(&format!("avatars.{host}"))
                        || (at(host) && url.path().starts_with("/avatars/")))))
    })
}

fn author_email_query(email: &str) -> Result<String> {
    // Keep commit-controlled text literal within the fixed search expression.
    if email.len() > 254
        || !email.contains('@')
        || email
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || matches!(c, '"' | '\\'))
    {
        return Err(AppError::new("invalid_request", "Invalid author email."));
    }
    Ok(format!("\"{email}\" in:email type:user"))
}

fn profile_avatar<'a>(profile: &'a Value, email: &str) -> Option<&'a str> {
    profile["email"]
        .as_str()
        .filter(|found| found.eq_ignore_ascii_case(email))?;
    profile["avatar_url"]
        .as_str()
        .filter(|url| is_avatar_url(url))
}

fn author_commits_path(owner: &str, repo: &str, from: Option<&str>) -> Result<String> {
    let path = repo_path(Some(owner), Some(repo))?;
    Ok(match from {
        Some(oid) => {
            crate::git::validate_oid(oid)?;
            format!("{path}/commits?per_page=100&sha={oid}")
        }
        None => format!("{path}/commits?per_page=100"),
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

/// A comment on one line of a pull request's diff, sent with a review.
#[derive(Debug, Deserialize, Serialize)]
pub struct LineComment {
    path: String,
    line: u32,
    side: String,
    body: String,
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
        /// The head commit its line comments were written for.
        #[serde(default)]
        sha: String,
        #[serde(default)]
        comments: Vec<LineComment>,
    },
    Merge {
        number: u32,
        method: String,
        /// Head commit the user reviewed; GitHub refuses the merge if it moved.
        sha: String,
    },
    /// A review comment on one line of a pull request's diff, or a reply to
    /// an existing comment's thread.
    Comment {
        number: u32,
        body: String,
        /// Reply to this comment's thread; the line fields are then unused.
        #[serde(default, rename = "replyTo")]
        reply_to: Option<u64>,
        /// The head commit the diff was read from.
        #[serde(default)]
        sha: String,
        #[serde(default)]
        path: String,
        #[serde(default)]
        line: u32,
        /// `RIGHT` for added and unchanged lines, `LEFT` for removed ones.
        #[serde(default)]
        side: String,
    },
    Edit {
        number: u32,
        title: String,
        body: String,
    },
    Close {
        number: u32,
    },
    Reopen {
        number: u32,
    },
    /// Ask one person for a review, or withdraw the request.
    Reviewer {
        number: u32,
        login: String,
        remove: bool,
    },
    Draft {
        number: u32,
        draft: bool,
    },
    /// Mark one file as viewed by the signed-in person, or not.
    Viewed {
        number: u32,
        path: String,
        viewed: bool,
    },
    /// Merge the base branch's newer commits into the pull request's branch, on
    /// GitHub, only while its head is still the commit the user saw.
    UpdateBranch {
        number: u32,
        sha: String,
    },
    /// Let GitHub merge once reviews and checks pass, or stop it from doing so.
    AutoMerge {
        number: u32,
        enable: bool,
        #[serde(default)]
        method: String,
        /// The head commit the user reviewed; GitHub refuses if it moved.
        #[serde(default)]
        sha: String,
    },
}

const VIEWED_PAGES: usize = 30;
const VIEWED_QUERY: &str = "query($owner: String!, $repo: String!, $number: Int!, $after: String) { repository(owner: $owner, name: $repo) { pullRequest(number: $number) { files(first: 100, after: $after) { nodes { path viewerViewedState } pageInfo { hasNextPage endCursor } } } } }";

/// Collect one page of viewed states; returns whether there are more, and from where.
fn viewed_page(
    files: &Value,
    viewed: &mut Vec<String>,
    dismissed: &mut Vec<String>,
) -> (bool, Value) {
    for file in files["nodes"].as_array().into_iter().flatten() {
        let Some(path) = file["path"].as_str() else {
            continue;
        };
        match file["viewerViewedState"].as_str() {
            Some("VIEWED") => viewed.push(path.into()),
            Some("DISMISSED") => dismissed.push(path.into()),
            _ => {}
        }
    }
    let info = &files["pageInfo"];
    let next = info["endCursor"].clone();
    (
        info["hasNextPage"].as_bool() == Some(true) && next.is_string(),
        next,
    )
}

/// The fixed GraphQL mutation for a pull action that needs one, with its variables
/// but for the pull request's ID; None for actions sent through the REST API.
fn graphql_plan(action: &PullAction) -> Result<Option<(u32, &'static str, Value)>> {
    let invalid = |message: &str| Err(AppError::new("invalid_request", message));
    Ok(match action {
        PullAction::Viewed {
            number,
            path,
            viewed,
        } => {
            pull_number(Some(u64::from(*number)))?;
            if path.is_empty() || path.len() > 4096 || path.contains('\0') {
                return invalid("Choose a file in this pull request.");
            }
            let query = if *viewed {
                "mutation($id: ID!, $path: String!) { markFileAsViewed(input: {pullRequestId: $id, path: $path}) { pullRequest { id } } }"
            } else {
                "mutation($id: ID!, $path: String!) { unmarkFileAsViewed(input: {pullRequestId: $id, path: $path}) { pullRequest { id } } }"
            };
            Some((*number, query, json!({"path":path})))
        }
        PullAction::AutoMerge {
            number,
            enable,
            method,
            sha,
        } => {
            pull_number(Some(u64::from(*number)))?;
            if !*enable {
                return Ok(Some((
                    *number,
                    "mutation($id: ID!) { disablePullRequestAutoMerge(input: {pullRequestId: $id}) { pullRequest { number } } }",
                    json!({}),
                )));
            }
            let method = match method.as_str() {
                "merge" => "MERGE",
                "squash" => "SQUASH",
                "rebase" => "REBASE",
                _ => return invalid("Choose merge, squash or rebase."),
            };
            if sha.len() != 40 || !sha.bytes().all(|b| b.is_ascii_hexdigit()) {
                return invalid("Reload the pull request before turning on auto-merge.");
            }
            Some((
                *number,
                "mutation($id: ID!, $method: PullRequestMergeMethod!, $head: GitObjectID!) { enablePullRequestAutoMerge(input: {pullRequestId: $id, mergeMethod: $method, expectedHeadOid: $head}) { pullRequest { number } } }",
                json!({"method":method,"head":sha}),
            ))
        }
        _ => None,
    })
}

/// A GitHub login; app accounts end in `[bot]`.
fn valid_login(login: &str) -> bool {
    let name = login.strip_suffix("[bot]").unwrap_or(login);
    !name.is_empty()
        && name.len() <= 100
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn draft_mutation(id: &str, draft: bool) -> Value {
    let query = if draft {
        "mutation($id: ID!) { convertPullRequestToDraft(input: {pullRequestId: $id}) { pullRequest { isDraft } } }"
    } else {
        "mutation($id: ID!) { markPullRequestReadyForReview(input: {pullRequestId: $id}) { pullRequest { isDraft } } }"
    };
    json!({"query":query,"variables":{"id":id}})
}
/// GraphQL reports refusals in a successful response.
fn graphql_result(value: Value) -> Result<Value> {
    match value["errors"][0]["message"].as_str() {
        Some(message) => Err(AppError::new("github_request", message)),
        None if value["errors"].as_array().is_some_and(|e| !e.is_empty()) => Err(AppError::new(
            "github_request",
            "GitHub refused the change.",
        )),
        None => Ok(value["data"].clone()),
    }
}

#[derive(Deserialize)]
pub struct IssueFilter {
    #[serde(default)]
    text: String,
    #[serde(default)]
    label: String,
    /// A login, `@me`, or empty for anyone.
    #[serde(default)]
    assignee: String,
    closed: bool,
}

#[derive(Deserialize)]
pub struct PullFilter {
    #[serde(default)]
    text: String,
    who: PullsOf,
    closed: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum PullsOf {
    Anyone,
    /// Opened by the account.
    Mine,
    /// Waiting for a review by the account or one of its teams.
    Review,
}

/// The start of a search for one repository's issues or pull requests.
fn search_scope(owner: &str, repo: &str, kind: &str, closed: bool) -> Result<String> {
    repo_path(Some(owner), Some(repo))?;
    let state = if closed { "closed" } else { "open" };
    Ok(format!("repo:{owner}/{repo} is:{kind} state:{state}"))
}
/// Text that can be quoted in a search.
fn search_text(value: &str) -> String {
    value.replace(['"', '\\'], " ").trim().to_owned()
}
/// Words to search for. Quoting keeps text such as `repo:other` from becoming a
/// search qualifier.
fn search_words(text: &str) -> Result<String> {
    if text.chars().count() > 200 {
        return Err(AppError::new(
            "invalid_request",
            "Search for up to 200 characters.",
        ));
    }
    Ok(search_text(text)
        .split_whitespace()
        .map(|word| format!(" \"{word}\""))
        .collect())
}
fn pull_query(owner: &str, repo: &str, filter: &PullFilter) -> Result<String> {
    let who = match filter.who {
        PullsOf::Anyone => "",
        PullsOf::Mine => " author:@me",
        PullsOf::Review => " review-requested:@me",
    };
    let scope = search_scope(owner, repo, "pr", filter.closed)?;
    Ok(scope + who + &search_words(&filter.text)?)
}
fn issue_query(owner: &str, repo: &str, filter: &IssueFilter) -> Result<String> {
    if filter.label.chars().count() > 100 {
        return Err(AppError::new("invalid_request", "Choose a label."));
    }
    let mut query = search_scope(owner, repo, "issue", filter.closed)?;
    let label = search_text(&filter.label);
    if !label.is_empty() {
        query += &format!(" label:\"{label}\"");
    }
    if !filter.assignee.is_empty() {
        if filter.assignee != "@me" && !valid_login(&filter.assignee) {
            return Err(AppError::new("invalid_request", "Choose an assignee."));
        }
        query += &format!(" assignee:{}", filter.assignee);
    }
    Ok(query + &search_words(&filter.text)?)
}
fn search_url(query: &str, page: u32, count: u32) -> Result<url::Url> {
    // GitHub returns at most 1,000 results.
    url::Url::parse_with_params(
        &format!("{}/search/issues", api_base(&host())),
        [
            ("q", query),
            ("sort", "updated"),
            ("order", "desc"),
            ("per_page", &count.to_string()),
            ("page", &page.clamp(1, 1000 / count).to_string()),
        ],
    )
    .map_err(|e| AppError::new("invalid_request", e))
}

/// A workflow run, without the bulk of GitHub's answer.
#[derive(Debug, Serialize, PartialEq)]
pub struct Run {
    id: u64,
    attempt: u64,
    name: String,
    title: String,
    branch: String,
    event: String,
    status: String,
    conclusion: Option<String>,
    /// The pull requests it ran for, in the same repository.
    pulls: Vec<u64>,
}
fn started_runs_path(owner: &str, repo: &str, login: &str) -> Result<String> {
    if !valid_login(login) {
        return Err(AppError::new("invalid_request", "Choose an account."));
    }
    Ok(format!(
        "{}/actions/runs?actor={login}&per_page=20",
        repo_path(Some(owner), Some(repo))?
    ))
}
fn run_items(value: &Value) -> Vec<Run> {
    let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();
    value["workflow_runs"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|run| {
            Some(Run {
                id: run["id"].as_u64()?,
                attempt: run["run_attempt"].as_u64().unwrap_or(1),
                name: text(&run["name"]),
                title: text(&run["display_title"]),
                branch: text(&run["head_branch"]),
                event: text(&run["event"]),
                status: text(&run["status"]),
                conclusion: run["conclusion"].as_str().map(str::to_owned),
                pulls: run["pull_requests"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|pull| pull["number"].as_u64())
                    .collect(),
            })
        })
        .collect()
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Alert {
    /// `owner/name`.
    repo: String,
    number: u64,
    title: String,
}
#[derive(Debug, Serialize, PartialEq)]
pub struct Alerts {
    reviews: Vec<Alert>,
    failing: Vec<Alert>,
}
/// Something on GitHub waiting for the signed-in person.
#[derive(Debug, Serialize, PartialEq)]
pub struct InboxItem {
    /// `owner/name`.
    repo: String,
    number: u64,
    title: String,
    /// A pull request rather than an issue.
    pull: bool,
    /// When it last changed (ISO 8601).
    updated: String,
    author: Option<String>,
}
/// What needs the signed-in person's attention, newest first in each list.
#[derive(Debug, Serialize, PartialEq)]
pub struct Inbox {
    reviews: Vec<InboxItem>,
    failing: Vec<InboxItem>,
    changes: Vec<InboxItem>,
    mentions: Vec<InboxItem>,
    assigned: Vec<InboxItem>,
}
/// Each list of the inbox and the search that fills it.
const INBOX_QUERIES: [&str; 5] = [
    "is:open is:pr archived:false review-requested:@me",
    "is:open is:pr archived:false author:@me status:failure",
    "is:open is:pr archived:false author:@me review:changes_requested",
    "is:open archived:false mentions:@me",
    "is:open archived:false assignee:@me",
];
const INBOX_SIZE: u32 = 30;
fn inbox_items(value: &Value) -> Vec<InboxItem> {
    value["items"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let (rest, name) = item["repository_url"].as_str()?.rsplit_once('/')?;
            let owner = rest.rsplit('/').next()?;
            Some(InboxItem {
                repo: format!("{owner}/{name}"),
                number: item["number"].as_u64()?,
                title: item["title"].as_str()?.to_owned(),
                pull: item.get("pull_request").is_some_and(|pull| !pull.is_null()),
                updated: item["updated_at"].as_str().unwrap_or_default().to_owned(),
                author: item["user"]["login"].as_str().map(str::to_owned),
            })
        })
        .collect()
}

fn alert_items(value: &Value) -> Vec<Alert> {
    value["items"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let (rest, name) = item["repository_url"].as_str()?.rsplit_once('/')?;
            let owner = rest.rsplit('/').next()?;
            Some(Alert {
                repo: format!("{owner}/{name}"),
                number: item["number"].as_u64()?,
                title: item["title"].as_str()?.to_owned(),
            })
        })
        .collect()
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

const REVIEW_COMMENTS: usize = 100;

/// A full hexadecimal commit ID.
fn is_commit_id(value: &str) -> bool {
    value.len() == 40 && value.bytes().all(|b| b.is_ascii_hexdigit())
}

/// A branch name for a URL path: its slashes kept, everything else unusual escaped.
fn branch_in_path(branch: &str) -> String {
    branch
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-._~/".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}

/// The comparison that says how many commits `base` has that `head` lacks.
fn behind_path(owner: &str, repo: &str, base: &str, head: &str) -> Result<String> {
    let base_path = repo_path(Some(owner), Some(repo))?;
    if !valid_branch(base) || !is_commit_id(head) {
        return Err(AppError::new(
            "invalid_request",
            "Reload the pull request to compare its branch.",
        ));
    }
    Ok(format!(
        "{base_path}/compare/{}...{head}?per_page=1",
        branch_in_path(base)
    ))
}

/// Check the commit, file and line that a comment is about.
fn check_line(sha: &str, path: &str, line: u32, side: &str) -> Result<()> {
    let invalid = |message: &str| Err(AppError::new("invalid_request", message));
    if sha.len() != 40 || !sha.bytes().all(|b| b.is_ascii_hexdigit()) {
        return invalid("Reload the pull request before commenting.");
    }
    if path.is_empty()
        || path.len() > 4096
        || path.starts_with('/')
        || path.chars().any(char::is_control)
    {
        return invalid("Choose a file in this pull request.");
    }
    if line == 0 || !matches!(side, "LEFT" | "RIGHT") {
        return invalid("Choose a line to comment on.");
    }
    Ok(())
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
            sha,
            comments,
        } => {
            let number = pull_number(Some(u64::from(*number)))?;
            if !matches!(event.as_str(), "APPROVE" | "COMMENT" | "REQUEST_CHANGES") {
                return invalid("Choose approve, comment or request changes.");
            }
            let wordless = event == "APPROVE" || (event == "COMMENT" && !comments.is_empty());
            if !wordless && body.trim().is_empty() {
                return invalid("Write a comment for this review.");
            }
            if body.chars().count() > BODY_LIMIT {
                return invalid("The review is too long for GitHub.");
            }
            if comments.len() > REVIEW_COMMENTS {
                return invalid("Send at most 100 line comments with a review.");
            }
            let mut request = json!({"event":event,"body":body});
            if !comments.is_empty() {
                for comment in comments {
                    check_line(sha, &comment.path, comment.line, &comment.side)?;
                    if comment.body.trim().is_empty() || comment.body.chars().count() > BODY_LIMIT {
                        return invalid("A line comment is empty or too long for GitHub.");
                    }
                }
                request["commit_id"] = json!(sha);
                request["comments"] = json!(comments);
            }
            Ok((
                reqwest::Method::POST,
                format!("{base_path}/pulls/{number}/reviews"),
                request,
            ))
        }
        PullAction::Merge {
            number,
            method,
            sha,
        } => {
            let number = pull_number(Some(u64::from(*number)))?;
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
        PullAction::Comment {
            number,
            body,
            reply_to,
            sha,
            path,
            line,
            side,
        } => {
            let number = pull_number(Some(u64::from(*number)))?;
            if body.trim().is_empty() {
                return invalid("Write a comment first.");
            }
            if body.chars().count() > BODY_LIMIT {
                return invalid("The comment is too long for GitHub.");
            }
            if let Some(id) = reply_to {
                return Ok((
                    reqwest::Method::POST,
                    format!("{base_path}/pulls/{number}/comments/{id}/replies"),
                    json!({"body":body}),
                ));
            }
            check_line(sha, path, *line, side)?;
            Ok((
                reqwest::Method::POST,
                format!("{base_path}/pulls/{number}/comments"),
                json!({"body":body,"commit_id":sha,"path":path,"line":line,"side":side}),
            ))
        }
        PullAction::Edit {
            number,
            title,
            body,
        } => {
            let number = pull_number(Some(u64::from(*number)))?;
            let title = title.trim();
            if title.is_empty() || title.chars().count() > 256 {
                return invalid("Enter a title of up to 256 characters.");
            }
            if body.chars().count() > BODY_LIMIT {
                return invalid("The description is too long for GitHub.");
            }
            Ok((
                reqwest::Method::PATCH,
                format!("{base_path}/pulls/{number}"),
                json!({"title":title,"body":body}),
            ))
        }
        PullAction::Close { number } | PullAction::Reopen { number } => {
            let state = match action {
                PullAction::Close { .. } => "closed",
                _ => "open",
            };
            Ok((
                reqwest::Method::PATCH,
                format!(
                    "{base_path}/pulls/{}",
                    pull_number(Some(u64::from(*number)))?
                ),
                json!({"state":state}),
            ))
        }
        PullAction::Reviewer {
            number,
            login,
            remove,
        } => {
            let number = pull_number(Some(u64::from(*number)))?;
            if !valid_login(login) {
                return invalid("Choose a reviewer.");
            }
            Ok((
                if *remove {
                    reqwest::Method::DELETE
                } else {
                    reqwest::Method::POST
                },
                format!("{base_path}/pulls/{number}/requested_reviewers"),
                json!({"reviewers":[login]}),
            ))
        }
        PullAction::UpdateBranch { number, sha } => {
            let number = pull_number(Some(u64::from(*number)))?;
            if !is_commit_id(sha) {
                return invalid("Reload the pull request before updating its branch.");
            }
            Ok((
                reqwest::Method::PUT,
                format!("{base_path}/pulls/{number}/update-branch"),
                json!({"expected_head_sha":sha}),
            ))
        }
        // Sent through GraphQL by `set_draft` and `graphql_plan`.
        PullAction::Draft { .. } | PullAction::Viewed { .. } | PullAction::AutoMerge { .. } => {
            invalid("Choose a pull request.")
        }
    }
}

/// The issue writes GitKitten can send; never a general API proxy.
#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum IssueAction {
    Create {
        title: String,
        body: String,
    },
    Comment {
        number: u64,
        body: String,
    },
    Edit {
        number: u64,
        title: String,
        body: String,
    },
    Close {
        number: u64,
        reason: String,
    },
    Reopen {
        number: u64,
    },
    /// Add or remove one label.
    Label {
        number: u64,
        label: String,
        remove: bool,
    },
    /// Assign or unassign one person.
    Assign {
        number: u64,
        login: String,
        remove: bool,
    },
}

fn issue_plan(
    owner: &str,
    repo: &str,
    action: &IssueAction,
) -> Result<(reqwest::Method, String, Value)> {
    let issues = format!("{}/issues", repo_path(Some(owner), Some(repo))?);
    let invalid = |message: &str| Err(AppError::new("invalid_request", message));
    let chosen = |number: &u64| positive(Some(*number), "Choose an issue.");
    match action {
        IssueAction::Create { title, body } => {
            let title = title.trim();
            if title.is_empty() || title.chars().count() > 256 {
                return invalid("Enter a title of up to 256 characters.");
            }
            if body.chars().count() > BODY_LIMIT {
                return invalid("The description is too long for GitHub.");
            }
            Ok((
                reqwest::Method::POST,
                issues,
                json!({"title":title,"body":body}),
            ))
        }
        IssueAction::Edit {
            number,
            title,
            body,
        } => {
            let number = chosen(number)?;
            let title = title.trim();
            if title.is_empty() || title.chars().count() > 256 {
                return invalid("Enter a title of up to 256 characters.");
            }
            if body.chars().count() > BODY_LIMIT {
                return invalid("The description is too long for GitHub.");
            }
            Ok((
                reqwest::Method::PATCH,
                format!("{issues}/{number}"),
                json!({"title":title,"body":body}),
            ))
        }
        IssueAction::Comment { number, body } => {
            let number = chosen(number)?;
            if body.trim().is_empty() {
                return invalid("Write a comment first.");
            }
            if body.chars().count() > BODY_LIMIT {
                return invalid("The comment is too long for GitHub.");
            }
            Ok((
                reqwest::Method::POST,
                format!("{issues}/{number}/comments"),
                json!({"body":body}),
            ))
        }
        IssueAction::Close { number, reason } => {
            let number = chosen(number)?;
            if !matches!(reason.as_str(), "completed" | "not_planned") {
                return invalid("Choose why the issue is closed.");
            }
            Ok((
                reqwest::Method::PATCH,
                format!("{issues}/{number}"),
                json!({"state":"closed","state_reason":reason}),
            ))
        }
        IssueAction::Label {
            number,
            label,
            remove,
        } => {
            let number = chosen(number)?;
            if label.trim().is_empty()
                || label.chars().count() > 100
                || label.chars().any(char::is_control)
                || matches!(label.as_str(), "." | "..")
            {
                return invalid("Choose a label.");
            }
            let path = format!("{issues}/{number}/labels");
            if !remove {
                return Ok((reqwest::Method::POST, path, json!({"labels":[label]})));
            }
            // Label names can hold any character, including a slash.
            let mut url = url::Url::parse("https://label.invalid/")
                .map_err(|e| AppError::new("invalid_request", e))?;
            if let Ok(mut segments) = url.path_segments_mut() {
                segments.clear().push(label);
            }
            Ok((
                reqwest::Method::DELETE,
                format!("{path}{}", url.path()),
                json!({}),
            ))
        }
        IssueAction::Assign {
            number,
            login,
            remove,
        } => {
            let number = chosen(number)?;
            if !valid_login(login) {
                return invalid("Choose an assignee.");
            }
            Ok((
                if *remove {
                    reqwest::Method::DELETE
                } else {
                    reqwest::Method::POST
                },
                format!("{issues}/{number}/assignees"),
                json!({"assignees":[login]}),
            ))
        }
        IssueAction::Reopen { number } => Ok((
            reqwest::Method::PATCH,
            format!("{issues}/{}", chosen(number)?),
            json!({"state":"open"}),
        )),
    }
}

/// The GitHub Actions writes GitKitten can send.
#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum RunAction {
    Rerun {
        run: u64,
    },
    RerunFailed {
        run: u64,
    },
    RerunJob {
        job: u64,
    },
    Cancel {
        run: u64,
    },
    /// Start a workflow that has a `workflow_dispatch` trigger.
    Dispatch {
        workflow: u64,
        branch: String,
        inputs: std::collections::BTreeMap<String, String>,
    },
}

/// The body a run action sends; only starting a workflow has one.
fn run_body(action: &RunAction) -> Result<Option<Value>> {
    let RunAction::Dispatch { branch, inputs, .. } = action else {
        return Ok(None);
    };
    check_branch(branch)?;
    let size: usize = inputs
        .iter()
        .map(|(key, value)| key.len() + value.len())
        .sum();
    if inputs.len() > 25 || size > 65_000 || inputs.keys().any(String::is_empty) {
        return Err(AppError::new(
            "invalid_request",
            "GitHub accepts up to 25 workflow inputs, 65,000 characters in all.",
        ));
    }
    Ok(Some(
        json!({"ref": format!("refs/heads/{branch}"), "inputs": inputs}),
    ))
}
fn check_branch(branch: &str) -> Result<()> {
    if branch.trim().is_empty() || branch.len() > 255 || branch.chars().any(char::is_control) {
        return Err(AppError::new("invalid_request", "Choose a branch."));
    }
    Ok(())
}

/// A workflow file's address; only files GitHub reads workflows from are allowed.
fn workflow_file_path(owner: &str, repo: &str, file: &str) -> Result<String> {
    let name = file.strip_prefix(".github/workflows/").unwrap_or("");
    let yaml = name.ends_with(".yml") || name.ends_with(".yaml");
    if !yaml || name.contains(['/', '\\']) || name.chars().any(char::is_control) {
        return Err(AppError::new("invalid_request", "Choose a workflow."));
    }
    let mut url = url::Url::parse("https://github.invalid").map_err(crate::git::io_error)?;
    url.path_segments_mut()
        .map_err(|_| AppError::new("invalid_request", "Choose a workflow."))?
        .push(name);
    Ok(format!(
        "{}/contents/.github/workflows{}",
        repo_path(Some(owner), Some(repo))?,
        url.path()
    ))
}
fn template_path(resource: &str, name: &str) -> Result<String> {
    let known = matches!(resource, "gitignores" | "licenses");
    let plain = !name.is_empty()
        && name.len() <= 60
        && !name.starts_with('.')
        && name
            .chars()
            .all(|letter| letter.is_ascii_alphanumeric() || "+-._".contains(letter));
    if !known || !plain {
        return Err(AppError::new("invalid_request", "Choose a template."));
    }
    // `+` is literal in a path, so names such as C++ need no encoding.
    Ok(format!(
        "{}/{name}",
        read_path(resource, 1, None, None, None)?
    ))
}
fn workflow_text(value: &Value) -> Option<String> {
    use base64::Engine;
    let content: String = value["content"].as_str()?.split_whitespace().collect();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(content)
        .ok()?;
    String::from_utf8(bytes).ok()
}

fn run_path(owner: &str, repo: &str, action: &RunAction) -> Result<String> {
    let actions = format!("{}/actions", repo_path(Some(owner), Some(repo))?);
    let chosen = |run: &u64| positive(Some(*run), "Choose a workflow run.");
    Ok(match action {
        RunAction::Rerun { run } => format!("{actions}/runs/{}/rerun", chosen(run)?),
        RunAction::RerunFailed { run } => {
            format!("{actions}/runs/{}/rerun-failed-jobs", chosen(run)?)
        }
        RunAction::RerunJob { job } => format!(
            "{actions}/jobs/{}/rerun",
            positive(Some(*job), "Choose a job.")?
        ),
        RunAction::Cancel { run } => format!("{actions}/runs/{}/cancel", chosen(run)?),
        RunAction::Dispatch { workflow, .. } => format!(
            "{actions}/workflows/{}/dispatches",
            positive(Some(*workflow), "Choose a workflow.")?
        ),
    })
}

fn job_log_path(owner: &str, repo: &str, job: u64) -> Result<String> {
    Ok(format!(
        "{}/actions/jobs/{}/logs",
        repo_path(Some(owner), Some(repo))?,
        positive(Some(job), "Choose a job.")?
    ))
}

/// The end of a job's log; `truncated` when earlier lines were left out.
#[derive(Debug, Serialize, PartialEq)]
pub struct JobLog {
    text: String,
    truncated: bool,
}

const LOG_LIMIT: usize = 512 * 1024;
const LOG_DOWNLOAD_LIMIT: usize = 64 * 1024 * 1024;

/// Keeps only the last [`LOG_LIMIT`] bytes while a log of any length streams by.
#[derive(Default)]
struct LogTail {
    bytes: Vec<u8>,
    total: usize,
}
impl LogTail {
    fn push(&mut self, chunk: &[u8]) -> Result<()> {
        self.total += chunk.len();
        if self.total > LOG_DOWNLOAD_LIMIT {
            return Err(AppError::new(
                "github_log",
                "This log is too large to show here. Open the run on GitHub instead.",
            ));
        }
        self.bytes.extend_from_slice(chunk);
        // Trim in batches, so a long log is not shifted on every chunk.
        if self.bytes.len() > LOG_LIMIT * 2 {
            self.bytes.drain(..self.bytes.len() - LOG_LIMIT);
        }
        Ok(())
    }
    fn finish(mut self) -> JobLog {
        let truncated = self.total > LOG_LIMIT;
        if truncated {
            self.bytes
                .drain(..self.bytes.len().saturating_sub(LOG_LIMIT));
            // Start at a whole line.
            if let Some(end) = self.bytes.iter().position(|byte| *byte == b'\n') {
                self.bytes.drain(..=end);
            }
        }
        let text = String::from_utf8_lossy(&self.bytes);
        JobLog {
            text: text.trim_start_matches('\u{feff}').to_owned(),
            truncated,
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
    parse_remote_for(remote, &host())
}
/// Owner and repository of a remote on `host`; other servers are ignored.
fn parse_remote_for(remote: &str, host: &str) -> Option<(String, String)> {
    let name = host.split(':').next().unwrap_or(host);
    let path = remote
        .strip_prefix(&format!("git@{name}:"))
        .or_else(|| remote.strip_prefix(&format!("https://{host}/")))
        .or_else(|| remote.strip_prefix(&format!("ssh://git@{name}/")))?;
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
    fn templates_come_only_from_githubs_lists() {
        let path = |resource, name| template_path(resource, name).unwrap();
        assert_eq!(path("gitignores", "C++"), "/gitignore/templates/C++");
        assert_eq!(path("licenses", "apache-2.0"), "/licenses/apache-2.0");
        for name in ["", "..", "a/b", "a?b", "a b", "%2e"] {
            assert!(template_path("licenses", name).is_err(), "{name}");
        }
        assert!(template_path("user", "x").is_err());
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
            "author": {"login": "cat", "avatar_url": "https://avatars.githubusercontent.com/u/1?v=4"},
            "commit": {"verification": {"verified": true, "reason": "valid"}}
        });
        assert_eq!(
            commit_github_info(&verified),
            CommitGitHub {
                login: Some("cat".into()),
                avatar_url: Some("https://avatars.githubusercontent.com/u/1?v=4".into()),
                verified: true
            }
        );
        let unsigned = serde_json::json!({
            "author": {"login": "../evil", "avatar_url": "https://evil.example/a.png"},
            "commit": {"verification": {"verified": false, "reason": "unsigned"}}
        });
        assert_eq!(
            commit_github_info(&unsigned),
            CommitGitHub {
                login: None,
                avatar_url: None,
                verified: false
            }
        );
    }

    #[test]
    fn author_lookups_start_from_a_validated_commit() {
        let oid = "a".repeat(40);
        assert_eq!(
            author_commits_path("cat", "kitten", None).unwrap(),
            "/repos/cat/kitten/commits?per_page=100"
        );
        assert_eq!(
            author_commits_path("cat", "kitten", Some(&oid)).unwrap(),
            format!("/repos/cat/kitten/commits?per_page=100&sha={oid}")
        );
        assert!(author_commits_path("cat", "kitten", Some("main&page=2")).is_err());
    }

    #[test]
    fn author_profile_search_is_literal_and_requires_matching_email() {
        assert_eq!(
            author_email_query("cat@example.com").unwrap(),
            "\"cat@example.com\" in:email type:user"
        );
        for email in [
            "",
            "cat",
            "cat@example.com in:login",
            "cat\"@example.com",
            "cat\\@example.com",
        ] {
            assert!(author_email_query(email).is_err());
        }
        let profile = json!({"email": "Cat@Example.com", "avatar_url": "https://avatars.githubusercontent.com/u/42"});
        assert!(profile_avatar(&profile, "cat@example.com").is_some());
        assert!(profile_avatar(&profile, "dog@example.com").is_none());
        assert!(profile_avatar(
            &json!({"email": null, "avatar_url": "https://avatars.githubusercontent.com/u/42"}),
            "cat@example.com"
        )
        .is_none());
        assert!(profile_avatar(
            &json!({"email": "cat@example.com", "avatar_url": "https://evil.example/avatar"}),
            "cat@example.com"
        )
        .is_none());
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
        assert!(read_path("secrets", 1, Some("cat"), Some("kitten"), None).is_err());
    }

    #[test]
    fn sign_in_requests_repository_and_organisation_access_together() {
        let request = device_login_request("public-client-id").build().unwrap();
        let body: Value =
            serde_json::from_slice(request.body().unwrap().as_bytes().unwrap()).unwrap();
        assert_eq!(body["client_id"], "public-client-id");
        let scopes: Vec<_> = body["scope"].as_str().unwrap().split_whitespace().collect();
        assert!(scopes.contains(&"repo"));
        assert!(scopes.contains(&"read:user"));
        assert!(scopes.contains(&"read:org"));
        assert_eq!(request.method(), reqwest::Method::POST);
        assert_eq!(request.url().path(), "/login/device/code");
    }

    #[test]
    fn clone_list_includes_organisation_memberships_on_every_page() {
        for page in [1, 2, 10] {
            let path = read_path("repos", page, None, None, None).unwrap();
            let url = url::Url::parse(&format!("https://api.github.com{path}")).unwrap();
            let query: std::collections::HashMap<_, _> = url.query_pairs().collect();
            assert_eq!(url.path(), "/user/repos");
            assert_eq!(
                query["affiliation"],
                "owner,collaborator,organization_member"
            );
            assert_eq!(query["page"], page.to_string());
            assert_eq!(query["per_page"], "50");
        }
    }

    #[test]
    fn issue_and_workflow_reads_are_scoped() {
        let read = |resource: &str, number| {
            read_path(resource, 2, Some("cat"), Some("kitten"), number).map_err(|error| error.code)
        };
        assert_eq!(
            read("issues", None).unwrap(),
            "/repos/cat/kitten/issues?state=open&sort=updated&per_page=50&page=2"
        );
        assert!(read("issues_closed", None)
            .unwrap()
            .contains("state=closed"));
        assert_eq!(
            read("issue", Some(9)).unwrap(),
            "/repos/cat/kitten/issues/9"
        );
        assert_eq!(
            read("issue_comments", Some(9)).unwrap(),
            "/repos/cat/kitten/issues/9/comments?per_page=100&page=2"
        );
        assert_eq!(
            read("runs", None).unwrap(),
            "/repos/cat/kitten/actions/runs?per_page=50&page=2"
        );
        // Run IDs are larger than 32 bits.
        assert!(read("run_jobs", Some(17_000_000_000))
            .unwrap()
            .starts_with("/repos/cat/kitten/actions/runs/17000000000/jobs?"));
        for resource in ["issue", "issue_comments", "run_jobs"] {
            assert!(read(resource, None).is_err());
            assert!(read(resource, Some(0)).is_err());
        }
        assert_eq!(
            job_log_path("cat", "kitten", 5).unwrap(),
            "/repos/cat/kitten/actions/jobs/5/logs"
        );
        assert!(job_log_path("cat", "..", 5).is_err());
        assert!(job_log_path("cat", "kitten", 0).is_err());
    }

    #[test]
    fn issue_searches_stay_literal_and_in_the_repository() {
        let query = |value: Value| {
            issue_query(
                "cat",
                "kitten",
                &serde_json::from_value::<IssueFilter>(value).unwrap(),
            )
        };
        assert_eq!(
            query(json!({"closed":false})).unwrap(),
            "repo:cat/kitten is:issue state:open"
        );
        assert_eq!(
            query(json!({
                "closed": true,
                "text": "gate \"stuck\" repo:dog/secret",
                "label": "good \"first\" issue",
                "assignee": "@me"
            }))
            .unwrap(),
            "repo:cat/kitten is:issue state:closed label:\"good  first  issue\" assignee:@me \"gate\" \"stuck\" \"repo:dog/secret\""
        );
        assert!(query(json!({"closed":false,"assignee":"me repo:x/y"})).is_err());
        assert!(query(json!({"closed":false,"text":"a".repeat(201)})).is_err());
        let url = search_url("a \"b&c\"", 99, 50).unwrap();
        assert!(url.query_pairs().any(|(k, v)| k == "q" && v == "a \"b&c\""));
        assert!(url.query_pairs().any(|(k, v)| k == "page" && v == "20"));
    }

    #[test]
    fn pull_request_searches_stay_literal_and_in_the_repository() {
        let query = |owner: &str, value: Value| {
            let filter = serde_json::from_value::<PullFilter>(value).ok()?;
            pull_query(owner, "kitten", &filter).ok()
        };
        assert_eq!(
            query("cat", json!({"closed":false,"who":"review"})).unwrap(),
            "repo:cat/kitten is:pr state:open review-requested:@me"
        );
        assert_eq!(
            query(
                "cat",
                json!({"closed":true,"who":"mine","text":"gate \" repo:dog/secret"})
            )
            .unwrap(),
            "repo:cat/kitten is:pr state:closed author:@me \"gate\" \"repo:dog/secret\""
        );
        let anyone = |text: String| json!({"closed":false,"who":"anyone","text":text});
        assert!(query("cat", anyone("a".repeat(200))).is_some());
        assert!(query("cat", anyone("a".repeat(201))).is_none());
        assert!(query("cat repo:x", anyone("a".into())).is_none());
        assert!(query("cat", json!({"closed":false,"who":"@someone"})).is_none());
    }

    #[test]
    fn pull_request_management_builds_fixed_requests() {
        let plan = |value: Value| {
            write_plan(
                "cat",
                "kitten",
                &serde_json::from_value::<PullAction>(value).unwrap(),
            )
        };
        let (method, path, body) =
            plan(json!({"action":"edit","number":7,"title":" Gates ","body":"Why"})).unwrap();
        assert_eq!(method, reqwest::Method::PATCH);
        assert_eq!(path, "/repos/cat/kitten/pulls/7");
        assert_eq!(body, json!({"title":"Gates","body":"Why"}));
        assert!(plan(json!({"action":"edit","number":7,"title":" ","body":""})).is_err());
        assert_eq!(
            plan(json!({"action":"close","number":7})).unwrap().2,
            json!({"state":"closed"})
        );
        assert_eq!(
            plan(json!({"action":"reopen","number":7})).unwrap().2,
            json!({"state":"open"})
        );
        let (method, path, body) =
            plan(json!({"action":"reviewer","number":7,"login":"tabby","remove":true})).unwrap();
        assert_eq!(method, reqwest::Method::DELETE);
        assert_eq!(path, "/repos/cat/kitten/pulls/7/requested_reviewers");
        assert_eq!(body, json!({"reviewers":["tabby"]}));
        assert!(
            plan(json!({"action":"reviewer","number":7,"login":"a/b","remove":false})).is_err()
        );
        // The node ID travels as a variable, never inside the query.
        let mutation = draft_mutation("PR_\"x", false);
        assert!(mutation["query"]
            .as_str()
            .unwrap()
            .contains("markPullRequestReadyForReview"));
        assert!(!mutation["query"].as_str().unwrap().contains("PR_"));
        assert_eq!(mutation["variables"]["id"], "PR_\"x");
        assert!(graphql_result(json!({"data":null,"errors":[{"message":"No access"}]})).is_err());
        assert!(graphql_result(json!({"data":{"ok":true}})).is_ok());
        let viewed = |path: &str, viewed| PullAction::Viewed {
            number: 4,
            path: path.into(),
            viewed,
        };
        let (number, query, variables) =
            graphql_plan(&viewed("src/a b.rs", true)).unwrap().unwrap();
        assert_eq!(number, 4);
        assert!(query.contains("markFileAsViewed") && !query.contains("unmark"));
        assert_eq!(variables, json!({"path":"src/a b.rs"}));
        assert!(graphql_plan(&viewed("a", false))
            .unwrap()
            .unwrap()
            .1
            .contains("unmarkFileAsViewed"));
        assert!(graphql_plan(&viewed("", true)).is_err());
        let auto = |enable, method: &str, sha: &str| PullAction::AutoMerge {
            number: 4,
            enable,
            method: method.into(),
            sha: sha.into(),
        };
        let sha = "a".repeat(40);
        let (_, query, variables) = graphql_plan(&auto(true, "squash", &sha)).unwrap().unwrap();
        assert!(query.contains("enablePullRequestAutoMerge") && query.contains("expectedHeadOid"));
        assert_eq!(variables, json!({"method":"SQUASH","head":sha}));
        assert!(graphql_plan(&auto(true, "octopus", &sha)).is_err());
        assert!(graphql_plan(&auto(true, "merge", "abc")).is_err());
        let (_, query, _) = graphql_plan(&auto(false, "", "")).unwrap().unwrap();
        assert!(query.contains("disablePullRequestAutoMerge"));
        assert!(graphql_plan(&PullAction::Close { number: 4 })
            .unwrap()
            .is_none());
        assert!(write_plan("o", "r", &viewed("a", true)).is_err());
        let (mut seen, mut changed) = (vec![], vec![]);
        let page = json!({"nodes":[
            {"path":"a","viewerViewedState":"VIEWED"},
            {"path":"b","viewerViewedState":"DISMISSED"},
            {"path":"c","viewerViewedState":"UNVIEWED"}
        ],"pageInfo":{"hasNextPage":true,"endCursor":"next"}});
        assert_eq!(
            viewed_page(&page, &mut seen, &mut changed),
            (true, json!("next"))
        );
        assert_eq!(
            (seen, changed),
            (vec!["a".to_owned()], vec!["b".to_owned()])
        );
        let last = json!({"nodes":[],"pageInfo":{"hasNextPage":false,"endCursor":null}});
        assert!(!viewed_page(&last, &mut vec![], &mut vec![]).0);
        assert_eq!(
            graphql_url("github.example.com"),
            "https://github.example.com/api/graphql"
        );
    }

    #[test]
    fn labels_and_assignees_are_changed_one_at_a_time() {
        let plan = |value: Value| {
            issue_plan(
                "cat",
                "kitten",
                &serde_json::from_value::<IssueAction>(value).unwrap(),
            )
        };
        let (_, path, body) =
            plan(json!({"action":"label","number":9,"label":"bug","remove":false})).unwrap();
        assert_eq!(path, "/repos/cat/kitten/issues/9/labels");
        assert_eq!(body, json!({"labels":["bug"]}));
        let (method, path, _) =
            plan(json!({"action":"label","number":9,"label":"area/gates ?#","remove":true}))
                .unwrap();
        assert_eq!(method, reqwest::Method::DELETE);
        assert_eq!(
            path,
            "/repos/cat/kitten/issues/9/labels/area%2Fgates%20%3F%23"
        );
        assert!(plan(json!({"action":"label","number":9,"label":"..","remove":true})).is_err());
        let (method, path, _) =
            plan(json!({"action":"assign","number":9,"login":"tabby","remove":false})).unwrap();
        assert_eq!(method, reqwest::Method::POST);
        assert_eq!(path, "/repos/cat/kitten/issues/9/assignees");
    }

    #[test]
    fn started_runs_are_scoped_and_trimmed() {
        assert_eq!(
            started_runs_path("cat", "kitten", "tabby").unwrap(),
            "/repos/cat/kitten/actions/runs?actor=tabby&per_page=20"
        );
        assert!(started_runs_path("cat", "kitten", "tabby&x=1").is_err());
        let runs = run_items(&json!({"workflow_runs":[
            {"id":17_000_000_000u64,"run_attempt":2,"name":"CI","display_title":"Gates",
             "head_branch":"main","event":"push","status":"completed","conclusion":"success",
             "pull_requests":[{"number":7}]},
            {"name":"no id"}
        ]}));
        assert_eq!(runs.len(), 1);
        assert_eq!((runs[0].id, runs[0].attempt), (17_000_000_000, 2));
        assert_eq!(runs[0].conclusion.as_deref(), Some("success"));
        assert_eq!(runs[0].pulls, vec![7]);
    }

    #[test]
    fn update_branch_sends_the_head_the_user_saw() {
        let sha = "a".repeat(40);
        let (method, path, body) = write_plan(
            "cat",
            "kitten",
            &PullAction::UpdateBranch {
                number: 7,
                sha: sha.clone(),
            },
        )
        .unwrap();
        assert_eq!(method, reqwest::Method::PUT);
        assert_eq!(path, "/repos/cat/kitten/pulls/7/update-branch");
        assert_eq!(body, json!({ "expected_head_sha": sha }));
        for (number, sha) in [(7, "abc".to_string()), (0, "a".repeat(40))] {
            assert!(
                write_plan("cat", "kitten", &PullAction::UpdateBranch { number, sha }).is_err()
            );
        }
    }

    #[test]
    fn behind_counts_compare_a_branch_with_a_commit() {
        let head = "b".repeat(40);
        assert_eq!(
            behind_path("cat", "kitten", "release/1.0", &head).unwrap(),
            format!("/repos/cat/kitten/compare/release/1.0...{head}?per_page=1")
        );
        assert_eq!(
            behind_path("cat", "kitten", "fix#2", &head).unwrap(),
            format!("/repos/cat/kitten/compare/fix%232...{head}?per_page=1")
        );
        assert!(behind_path("cat", "kitten", "main", "HEAD").is_err());
        assert!(behind_path("cat", "kitten", "a..b", &head).is_err());
    }

    #[test]
    fn inbox_items_say_whether_they_are_pull_requests() {
        let found = inbox_items(&json!({"items":[
            {"repository_url":"https://api.github.com/repos/cat/kitten","number":7,"title":"Gates",
             "pull_request":{"url":"x"},"updated_at":"2026-01-02T03:04:05Z","user":{"login":"tom"}},
            {"repository_url":"https://api.github.com/repos/cat/kitten","number":8,"title":"Bowl",
             "updated_at":"2026-01-01T00:00:00Z","user":null},
            {"number":9}
        ]}));
        assert_eq!(found.len(), 2);
        assert!(found[0].pull);
        assert_eq!(found[0].author.as_deref(), Some("tom"));
        assert!(!found[1].pull);
        assert_eq!(found[1].author, None);
    }

    #[test]
    fn alerts_name_their_repository() {
        let found = alert_items(&json!({"items":[
            {"repository_url":"https://api.github.com/repos/cat/kitten","number":7,"title":"Gates"},
            {"number":8}
        ]}));
        assert_eq!(
            found,
            vec![Alert {
                repo: "cat/kitten".into(),
                number: 7,
                title: "Gates".into()
            }]
        );
    }

    #[test]
    fn issue_and_workflow_writes_build_exact_requests() {
        let issue = |value: Value| {
            issue_plan(
                "cat",
                "kitten",
                &serde_json::from_value::<IssueAction>(value).unwrap(),
            )
        };
        let (method, path, body) =
            issue(json!({"action":"create","title":" Gate B7 ","body":"Stuck"})).unwrap();
        assert_eq!(method, reqwest::Method::POST);
        assert_eq!(path, "/repos/cat/kitten/issues");
        assert_eq!(body, json!({"title":"Gate B7","body":"Stuck"}));
        let (_, path, body) =
            issue(json!({"action":"comment","number":9,"body":"Same here"})).unwrap();
        assert_eq!(path, "/repos/cat/kitten/issues/9/comments");
        assert_eq!(body, json!({"body":"Same here"}));
        let (method, path, body) =
            issue(json!({"action":"close","number":9,"reason":"not_planned"})).unwrap();
        assert_eq!(method, reqwest::Method::PATCH);
        assert_eq!(path, "/repos/cat/kitten/issues/9");
        assert_eq!(body, json!({"state":"closed","state_reason":"not_planned"}));
        let (_, _, body) = issue(json!({"action":"reopen","number":9})).unwrap();
        assert_eq!(body, json!({"state":"open"}));
        for invalid in [
            json!({"action":"create","title":" ","body":""}),
            json!({"action":"create","title":"x".repeat(257),"body":""}),
            json!({"action":"comment","number":9,"body":"  "}),
            json!({"action":"comment","number":0,"body":"Hi"}),
            json!({"action":"close","number":9,"reason":"bored"}),
            json!({"action":"reopen","number":0}),
        ] {
            assert!(issue(invalid).is_err());
        }

        let run = |value: Value| {
            run_path(
                "cat",
                "kitten",
                &serde_json::from_value::<RunAction>(value).unwrap(),
            )
        };
        for (request, path) in [
            (json!({"action":"rerun","run":7}), "runs/7/rerun"),
            (
                json!({"action":"rerun_failed","run":7}),
                "runs/7/rerun-failed-jobs",
            ),
            (json!({"action":"rerun_job","job":8}), "jobs/8/rerun"),
            (json!({"action":"cancel","run":7}), "runs/7/cancel"),
            (
                json!({"action":"dispatch","workflow":9,"branch":"main","inputs":{}}),
                "workflows/9/dispatches",
            ),
        ] {
            assert_eq!(
                run(request).unwrap(),
                format!("/repos/cat/kitten/actions/{path}")
            );
        }
        assert!(run(json!({"action":"rerun","run":0})).is_err());
        assert!(serde_json::from_value::<RunAction>(json!({"action":"delete","run":7})).is_err());
    }

    #[test]
    fn starting_a_workflow_sends_a_branch_and_bounded_inputs() {
        let body = |branch: &str, inputs: Value| {
            run_body(
                &serde_json::from_value(
                    json!({"action":"dispatch","workflow":9,"branch":branch,"inputs":inputs}),
                )
                .unwrap(),
            )
        };
        assert_eq!(
            body("feature/board", json!({"gate":"B7"})).unwrap(),
            Some(json!({"ref":"refs/heads/feature/board","inputs":{"gate":"B7"}}))
        );
        assert!(body(" ", json!({})).is_err());
        assert!(body("a\nb", json!({})).is_err());
        assert!(body("main", json!({"gate": "x".repeat(70_000)})).is_err());
        let many: serde_json::Map<_, _> = (0..26).map(|i| (i.to_string(), json!(""))).collect();
        assert!(body("main", Value::Object(many)).is_err());
        assert_eq!(run_body(&RunAction::Cancel { run: 7 }).unwrap(), None);
    }

    #[test]
    fn only_workflow_files_are_read() {
        assert_eq!(
            workflow_file_path("cat", "kitten", ".github/workflows/ci #1?.yml").unwrap(),
            "/repos/cat/kitten/contents/.github/workflows/ci%20%231%3F.yml"
        );
        for file in [
            "secrets.yml",
            ".github/workflows/../../secrets.yml",
            ".github/workflows/notes.md",
            "dynamic/pages/pages-build-deployment",
        ] {
            assert!(workflow_file_path("cat", "kitten", file).is_err(), "{file}");
        }
        assert_eq!(
            workflow_text(&json!({"content":"b246IHdvcmtm\nbG93X2Rpc3BhdGNo\n"})).as_deref(),
            Some("on: workflow_dispatch")
        );
        assert_eq!(workflow_text(&json!({"content":null})), None);
    }

    #[test]
    fn job_logs_keep_whole_lines_from_the_end() {
        let mut small = LogTail::default();
        small.push("\u{feff}one\n".as_bytes()).unwrap();
        small.push(b"two\n").unwrap();
        assert_eq!(
            small.finish(),
            JobLog {
                text: "one\ntwo\n".into(),
                truncated: false
            }
        );
        let mut long = LogTail::default();
        for number in 0..200_000 {
            long.push(format!("line {number}\n").as_bytes()).unwrap();
        }
        let log = long.finish();
        assert!(log.truncated);
        assert!(log.text.len() <= LOG_LIMIT);
        assert!(log.text.starts_with("line "));
        assert!(log.text.ends_with("line 199999\n"));
        let mut huge = LogTail::default();
        let block = vec![b'x'; 1024 * 1024];
        assert!((0..65).any(|_| huge.push(&block).is_err()));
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
            sha: String::new(),
            comments: vec![],
        };
        let (_, path, body) = write_plan("cat", "kitten", &review).unwrap();
        assert_eq!(path, "/repos/cat/kitten/pulls/7/reviews");
        assert_eq!(body, json!({"event":"APPROVE","body":""}));

        // Line comments go out with the review, on the commit they were written for.
        let batch = |event: &str, sha: &str, line: u32, text: &str| {
            let request = serde_json::from_value(json!({
                "action":"review","number":7,"event":event,"body":"","sha":sha,
                "comments":[{"path":"a.ts","line":line,"side":"RIGHT","body":text}],
            }));
            write_plan("cat", "kitten", &request.unwrap())
        };
        let head = "b".repeat(40);
        assert_eq!(
            batch("COMMENT", &head, 3, "Why?").unwrap().2,
            json!({"event":"COMMENT","body":"","commit_id":head,
                "comments":[{"path":"a.ts","line":3,"side":"RIGHT","body":"Why?"}]})
        );
        assert!(batch("REQUEST_CHANGES", &head, 3, "Why?").is_err());
        assert!(batch("COMMENT", "", 3, "Why?").is_err());
        assert!(batch("COMMENT", &head, 0, "Why?").is_err());
        assert!(batch("COMMENT", &head, 3, " ").is_err());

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

        let comment =
            |reply_to: Option<u64>, path: &str, line: u32, side: &str| PullAction::Comment {
                number: 7,
                body: "Nice".into(),
                reply_to,
                sha: sha.clone(),
                path: path.into(),
                line,
                side: side.into(),
            };
        let (method, path, body) =
            write_plan("cat", "kitten", &comment(None, "src/a b.ts", 12, "LEFT")).unwrap();
        assert_eq!(method, reqwest::Method::POST);
        assert_eq!(path, "/repos/cat/kitten/pulls/7/comments");
        assert_eq!(
            body,
            json!({"body":"Nice","commit_id":sha,"path":"src/a b.ts","line":12,"side":"LEFT"})
        );
        let (_, path, body) = write_plan("cat", "kitten", &comment(Some(42), "", 0, "")).unwrap();
        assert_eq!(path, "/repos/cat/kitten/pulls/7/comments/42/replies");
        assert_eq!(body, json!({"body":"Nice"}));
        for invalid in [
            comment(None, "", 1, "RIGHT"),
            comment(None, "/etc/passwd", 1, "RIGHT"),
            comment(None, "a", 0, "RIGHT"),
            comment(None, "a", 1, "UP"),
        ] {
            assert!(write_plan("cat", "kitten", &invalid).is_err());
        }
        assert!(
            read_path("pull_comments", 2, Some("cat"), Some("kitten"), Some(7))
                .unwrap()
                .ends_with("/pulls/7/comments?per_page=100&page=2")
        );
        assert!(
            read_path("pull_reviews", 3, Some("cat"), Some("kitten"), Some(7))
                .unwrap()
                .ends_with("/pulls/7/reviews?per_page=100&page=3")
        );
    }

    #[test]
    fn enterprise_hosts_are_validated_and_scope_remotes_and_avatars() {
        assert_eq!(normalize_host("").unwrap(), "github.com");
        assert_eq!(
            normalize_host(" https://GitHub.Example.com/ ").unwrap(),
            "github.example.com"
        );
        assert_eq!(
            normalize_host("git.corp.test:8443").unwrap(),
            "git.corp.test:8443"
        );
        for bad in [
            "http://github.example.com",
            "github.example.com/api",
            "me@github.example.com",
            "localhost",
            "github.example.com?x",
        ] {
            assert!(normalize_host(bad).is_err(), "{bad}");
        }
        assert_eq!(api_base("github.com"), "https://api.github.com");
        assert_eq!(
            api_base("github.example.com"),
            "https://github.example.com/api/v3"
        );

        let ghe = "github.example.com";
        for remote in [
            "git@github.example.com:team/app.git",
            "https://github.example.com/team/app",
            "ssh://git@github.example.com/team/app.git",
        ] {
            assert_eq!(
                parse_remote_for(remote, ghe),
                Some(("team".into(), "app".into()))
            );
        }
        assert!(parse_remote_for("https://github.com/team/app", ghe).is_none());
        assert!(parse_remote_for("https://github.example.com.evil.test/a/b", ghe).is_none());
        assert_eq!(
            parse_remote_for(
                "https://git.corp.test:8443/team/app.git",
                "git.corp.test:8443"
            ),
            Some(("team".into(), "app".into()))
        );

        assert!(is_avatar_url_for(
            "https://github.example.com/avatars/u/3?v=4",
            ghe
        ));
        assert!(is_avatar_url_for(
            "https://avatars.github.example.com/u/3",
            ghe
        ));
        assert!(!is_avatar_url_for(
            "https://github.example.com/settings",
            ghe
        ));
        assert!(!is_avatar_url_for(
            "https://github.com/avatars/u/3",
            "github.com"
        ));
        assert!(is_avatar_url_for(
            "https://avatars.githubusercontent.com/u/1",
            "github.com"
        ));
    }
    #[test]
    fn rate_limits_say_when_to_try_again() {
        let now = 1_000_000;
        let reset = (now + 600).to_string();
        assert_eq!(
            rate_limit_message(403, Some("0"), Some(&reset), None, now).unwrap(),
            "GitHub's request limit is used up for now. Try again in 10 minutes."
        );
        assert!(rate_limit_message(429, None, None, Some("30"), now)
            .unwrap()
            .contains("in a minute"));
        // A plain permission error is not a rate limit.
        assert_eq!(
            rate_limit_message(403, Some("4999"), Some(&reset), None, now),
            None
        );
        assert_eq!(
            rate_limit_message(404, Some("0"), Some(&reset), None, now),
            None
        );
    }

    #[test]
    fn branch_pulls_are_looked_up_by_their_exact_head() {
        assert_eq!(
            branch_pull_path("cat", "kitten", "fix/a&b=c").unwrap(),
            "/repos/cat/kitten/pulls?state=open&sort=updated&direction=desc&per_page=1&head=cat%3Afix%2Fa%26b%3Dc"
        );
        for branch in ["", "-x", "a..b", "a b"] {
            assert!(branch_pull_path("cat", "kitten", branch).is_err());
        }
        assert!(branch_pull_path("..", "kitten", "main").is_err());
    }

    #[test]
    fn checks_combine_runs_and_statuses() {
        let runs = json!({"check_runs":[
            {"name":"build","status":"completed","conclusion":"success","html_url":"https://github.com/a/b/runs/1","started_at":"2026-12-06T10:00:00Z","completed_at":"2026-12-06T10:01:20Z"},
            {"name":"lint","status":"in_progress","conclusion":null,"html_url":"javascript:alert(1)"},
            {"name":"e2e","status":"completed","conclusion":"timed_out"}
        ]});
        let statuses = json!({"statuses":[{"context":"ci/legacy","state":"error","target_url":"https://ci.example.com/1"}]});
        let checks = collect_checks(&runs, &statuses);
        let states: Vec<_> = checks
            .iter()
            .map(|check| (check.name.as_str(), check.state))
            .collect();
        assert_eq!(
            states,
            [
                ("build", "success"),
                ("lint", "pending"),
                ("e2e", "failure"),
                ("ci/legacy", "failure")
            ]
        );
        assert_eq!(checks[1].url, None);
        let first = serde_json::to_value(&checks[0]).unwrap();
        assert_eq!(first["started_at"], "2026-12-06T10:00:00Z");
        assert_eq!(first["completed_at"], "2026-12-06T10:01:20Z");
        assert_eq!(checks[3].started_at, None);
        assert_eq!(checks[3].url.as_deref(), Some("https://ci.example.com/1"));
    }

    #[test]
    fn created_repositories_need_an_https_clone_url() {
        let ok = json!({"full_name":"cat/kit","clone_url":"https://github.com/cat/kit.git","html_url":"https://github.com/cat/kit"});
        assert_eq!(created_repository(&ok).unwrap().full_name, "cat/kit");
        let bad = json!({"full_name":"cat/kit","clone_url":"ext::sh","html_url":"x"});
        assert!(created_repository(&bad).is_err());
    }

    #[test]
    fn comment_replies_deserialize_from_the_bridge() {
        let action: PullAction =
            serde_json::from_value(json!({"action":"comment","number":3,"body":"Yes","replyTo":9}))
                .unwrap();
        assert!(matches!(
            action,
            PullAction::Comment {
                reply_to: Some(9),
                ..
            }
        ));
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
                sha: String::new(),
                comments: vec![],
            },
            PullAction::Review {
                number: 7,
                event: "DISMISS".into(),
                body: "x".into(),
                sha: String::new(),
                comments: vec![],
            },
            PullAction::Review {
                number: 0,
                event: "APPROVE".into(),
                body: String::new(),
                sha: String::new(),
                comments: vec![],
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
