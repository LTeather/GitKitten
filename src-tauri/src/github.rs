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
fn token() -> Result<String> {
    vault()?
        .get_password()
        .map_err(|_| AppError::new("github_signed_out", "Connect GitHub in Settings."))
}

pub fn require_sign_in() -> Result<()> {
    token().map(|_| ())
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
            _ => "github_request",
        };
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
        if let Some(access_token) = value["access_token"].as_str() {
            let mut pending = self.pending.lock().map_err(crate::git::io_error)?;
            if pending.as_ref().map(|session| session.device_code.as_str()) != Some(&device_code) {
                return Err(AppError::new("github_cancelled", "Sign-in was cancelled."));
            }
            vault()?.set_password(access_token).map_err(|e| {
                AppError::new(
                    "credential_vault",
                    format!("Unable to save token securely: {e}"),
                )
            })?;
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
    ) -> Result<Value> {
        let path = match resource {
            "user" => "/user".to_string(),
            "repos" => format!(
                "/user/repos?sort=updated&per_page=50&page={}",
                page.clamp(1, 10000)
            ),
            "pulls" => {
                let (owner, repo) = (owner.unwrap_or(""), repo.unwrap_or(""));
                if !valid_component(owner) || !valid_component(repo) {
                    return Err(AppError::new("github_repo", "Invalid GitHub repository"));
                }
                format!(
                    "/repos/{owner}/{repo}/pulls?state=open&sort=updated&per_page=50&page={}",
                    page.clamp(1, 10000)
                )
            }
            _ => {
                return Err(AppError::new(
                    "invalid_request",
                    "Unsupported GitHub resource",
                ))
            }
        };
        let response = client()
            .get(format!("{API}{path}"))
            .bearer_auth(token()?)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .send()
            .await
            .map_err(|e| AppError::new("network", e))?;
        read_response(response).await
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
    fn github_remote_detection_is_host_specific() {
        assert_eq!(
            parse_remote("git@github.com:cat/kitten.git"),
            Some(("cat".into(), "kitten".into()))
        );
        assert!(parse_remote("https://github.com.evil.test/cat/kitten").is_none());
        assert!(parse_remote("https://github.com/cat/../kitten").is_none());
    }
}
