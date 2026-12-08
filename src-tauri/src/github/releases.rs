//! GitHub releases. Publishing one can create its tag, so that is never implied:
//! without a branch to tag, the tag has to exist on GitHub already.
use super::*;

const NOTES_LIMIT: usize = 125_000;

/// What a release says, for a new one or a change to one.
#[derive(Debug, Deserialize)]
pub struct ReleaseText {
    tag: String,
    /// The branch to tag when GitHub does not have the tag yet.
    #[serde(default)]
    target: Option<String>,
    name: String,
    body: String,
    draft: bool,
    prerelease: bool,
    /// Whether to mark it as the latest; only given when it is published.
    #[serde(default)]
    latest: Option<bool>,
}

/// The release writes GitKitten can send; never a general API proxy.
#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum ReleaseAction {
    Create {
        release: ReleaseText,
    },
    Edit {
        id: u64,
        release: ReleaseText,
    },
    /// Only drafts: published releases and their files are deleted on GitHub.
    DeleteDraft {
        id: u64,
    },
    /// Write notes from the pull requests merged since the last release.
    Notes {
        tag: String,
        #[serde(default)]
        target: Option<String>,
    },
}

impl GitHub {
    pub async fn write_release(
        &self,
        owner: &str,
        repo: &str,
        action: ReleaseAction,
    ) -> Result<Value> {
        let url = |path: &str| format!("{}{path}", api_base(&host()));
        if let ReleaseAction::DeleteDraft { id } = action {
            let path = release_path(owner, repo, id)?;
            let release = self.send(client().get(url(&path))).await?;
            if release["draft"].as_bool() != Some(true) {
                return Err(AppError::new(
                    "invalid_request",
                    "This release has been published. Delete it on GitHub.",
                ));
            }
            return self.send(client().delete(url(&path))).await;
        }
        let (method, path, body) = release_plan(owner, repo, &action)?;
        if let ReleaseAction::Create { release } | ReleaseAction::Edit { release, .. } = &action {
            if !release.draft
                && release.target.is_none()
                && !self.has_tag(owner, repo, &release.tag).await?
            {
                return Err(AppError::new(
                    "invalid_request",
                    format!(
                        "GitHub does not have the tag {}. Push it first.",
                        release.tag
                    ),
                ));
            }
        }
        self.send(client().request(method, url(&path)).json(&body))
            .await
    }

    /// Whether the repository on GitHub has a tag of exactly this name.
    pub async fn has_tag(&self, owner: &str, repo: &str, tag: &str) -> Result<bool> {
        let path = tag_path(owner, repo, tag)?;
        let response = self
            .send_raw(client().get(format!("{}{path}", api_base(&host()))))
            .await?;
        if response.status().as_u16() == 404 {
            return Ok(false);
        }
        let value = read_response(response).await?;
        Ok(value["ref"].as_str() == Some(&format!("refs/tags/{tag}")))
    }
}

fn check_tag(tag: &str) -> Result<()> {
    if valid_branch(tag) && !tag.starts_with('/') && !tag.ends_with('/') {
        return Ok(());
    }
    Err(AppError::new("invalid_request", "Enter a valid tag name."))
}
fn check_target(target: Option<&str>) -> Result<()> {
    match target {
        Some(branch) if !valid_branch(branch) => {
            Err(AppError::new("invalid_request", "Choose a branch to tag."))
        }
        _ => Ok(()),
    }
}
fn tag_path(owner: &str, repo: &str, tag: &str) -> Result<String> {
    check_tag(tag)?;
    let mut url = url::Url::parse("https://github.invalid").map_err(crate::git::io_error)?;
    url.path_segments_mut()
        .map_err(|_| AppError::new("invalid_request", "Enter a valid tag name."))?
        .extend(tag.split('/'));
    Ok(format!(
        "{}/git/ref/tags{}",
        repo_path(Some(owner), Some(repo))?,
        url.path()
    ))
}
fn release_path(owner: &str, repo: &str, id: u64) -> Result<String> {
    Ok(format!(
        "{}/releases/{}",
        repo_path(Some(owner), Some(repo))?,
        positive(Some(id), "Choose a release.")?
    ))
}
fn release_body(release: &ReleaseText) -> Result<Value> {
    check_tag(&release.tag)?;
    check_target(release.target.as_deref())?;
    if release.name.chars().count() > 256 {
        return Err(AppError::new(
            "invalid_request",
            "Enter a title of up to 256 characters.",
        ));
    }
    if release.body.chars().count() > NOTES_LIMIT {
        return Err(AppError::new(
            "invalid_request",
            "The release notes are too long for GitHub.",
        ));
    }
    let mut body = json!({
        "tag_name": release.tag,
        "name": release.name.trim(),
        "body": release.body,
        "draft": release.draft,
        "prerelease": release.prerelease,
    });
    if let Some(target) = &release.target {
        body["target_commitish"] = json!(target);
    }
    // GitHub refuses drafts and pre-releases as the latest.
    if let (Some(latest), false) = (release.latest, release.draft) {
        body["make_latest"] = json!((latest && !release.prerelease).to_string());
    }
    Ok(body)
}
fn release_plan(
    owner: &str,
    repo: &str,
    action: &ReleaseAction,
) -> Result<(reqwest::Method, String, Value)> {
    let releases = format!("{}/releases", repo_path(Some(owner), Some(repo))?);
    match action {
        ReleaseAction::Create { release } => {
            Ok((reqwest::Method::POST, releases, release_body(release)?))
        }
        ReleaseAction::Edit { id, release } => Ok((
            reqwest::Method::PATCH,
            release_path(owner, repo, *id)?,
            release_body(release)?,
        )),
        ReleaseAction::Notes { tag, target } => {
            check_tag(tag)?;
            check_target(target.as_deref())?;
            let mut body = json!({"tag_name":tag});
            if let Some(target) = target {
                body["target_commitish"] = json!(target);
            }
            Ok((
                reqwest::Method::POST,
                format!("{releases}/generate-notes"),
                body,
            ))
        }
        // Sent by `write_release` once it has seen that this is a draft.
        ReleaseAction::DeleteDraft { .. } => {
            Err(AppError::new("invalid_request", "Choose a release."))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan(request: Value) -> Result<(reqwest::Method, String, Value)> {
        release_plan("cat", "kitten", &serde_json::from_value(request).unwrap())
    }

    #[test]
    fn releases_build_exact_requests() {
        let create = |draft: bool, prerelease: bool| {
            plan(json!({"action":"create","release":{
                "tag":"v1.0","target":"main","name":" One ","body":"Notes",
                "draft":draft,"prerelease":prerelease,"latest":true,
            }}))
            .unwrap()
        };
        let (method, path, body) = create(false, false);
        assert_eq!(method, reqwest::Method::POST);
        assert_eq!(path, "/repos/cat/kitten/releases");
        assert_eq!(
            body,
            json!({"tag_name":"v1.0","target_commitish":"main","name":"One","body":"Notes",
                "draft":false,"prerelease":false,"make_latest":"true"})
        );
        assert_eq!(create(true, false).2.get("make_latest"), None);
        assert_eq!(create(false, true).2["make_latest"], "false");

        // Changing an old release must not make it the latest or move its tag.
        let (method, path, body) = plan(json!({"action":"edit","id":9,"release":
            {"tag":"v0.1","name":"","body":"","draft":false,"prerelease":false}}))
        .unwrap();
        assert_eq!(method, reqwest::Method::PATCH);
        assert_eq!(path, "/repos/cat/kitten/releases/9");
        assert_eq!(body.get("make_latest"), None);
        assert_eq!(body.get("target_commitish"), None);

        let (_, path, body) = plan(json!({"action":"notes","tag":"v1.0"})).unwrap();
        assert_eq!(path, "/repos/cat/kitten/releases/generate-notes");
        assert_eq!(body, json!({"tag_name":"v1.0"}));
        assert!(plan(json!({"action":"delete_draft","id":9})).is_err());
    }

    #[test]
    fn release_tags_and_branches_are_checked() {
        assert_eq!(
            tag_path("cat", "kitten", "app/v1.0#1").unwrap(),
            "/repos/cat/kitten/git/ref/tags/app/v1.0%231"
        );
        for tag in ["", "-v1", "v 1", "a..b", "v1/", "/v1", "v1?"] {
            assert!(tag_path("cat", "kitten", tag).is_err(), "{tag}");
            assert!(plan(json!({"action":"notes","tag":tag})).is_err(), "{tag}");
        }
        assert!(plan(json!({"action":"notes","tag":"v1","target":"a b"})).is_err());
        assert!(release_path("cat", "kitten", 0).is_err());
    }
}
