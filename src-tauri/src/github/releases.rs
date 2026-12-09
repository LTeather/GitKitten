//! GitHub releases. Publishing one can create its tag, so that is never implied:
//! without a branch to tag, the tag has to exist on GitHub already.
use super::*;

const NOTES_LIMIT: usize = 125_000;
/// Commits listed in generated notes: three pages of GitHub's comparison.
const COMMIT_PAGE: usize = 100;
const COMMIT_PAGES: usize = 3;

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
        if let ReleaseAction::Notes { tag, target } = &action {
            let notes = self.send(client().post(url(&path)).json(&body)).await?;
            return Ok(self
                .add_commits(owner, repo, notes, target.as_deref().unwrap_or(tag))
                .await);
        }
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

    /// GitHub's notes list only merged pull requests, so work pushed straight to
    /// a branch leaves just the changelog link. Then list the commits since the
    /// release GitHub compared against instead. Any failure keeps GitHub's notes.
    async fn add_commits(&self, owner: &str, repo: &str, mut notes: Value, head: &str) -> Value {
        let body = notes["body"].as_str().unwrap_or_default();
        if lists_changes(body) {
            return notes;
        }
        let Some(base) = previous_tag(body) else {
            return notes;
        };
        let Ok(path) = compare_path(owner, repo, &base, head) else {
            return notes;
        };
        let mut lines = Vec::new();
        let (mut total, mut seen) = (0, 0);
        for page in 1..=COMMIT_PAGES {
            let request = client().get(format!(
                "{}{path}?per_page={COMMIT_PAGE}&page={page}",
                api_base(&host())
            ));
            let Ok(compare) = self.send(request).await else {
                return notes;
            };
            total = compare["total_commits"].as_u64().unwrap_or(0) as usize;
            let commits = compare["commits"].as_array().cloned().unwrap_or_default();
            seen += commits.len();
            lines.extend(commit_lines(&commits));
            if commits.len() < COMMIT_PAGE || page * COMMIT_PAGE >= total {
                break;
            }
        }
        if let Some(text) = with_commits(body, &lines, total.saturating_sub(seen)) {
            notes["body"] = json!(text);
        }
        notes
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

/// Whether GitHub's notes already list changes, such as merged pull requests.
fn lists_changes(body: &str) -> bool {
    body.lines()
        .any(|line| line.starts_with("* ") || line.starts_with("- "))
}

/// The tag GitHub compared against, from its closing `compare/A...B` link.
fn previous_tag(body: &str) -> Option<String> {
    let (_, link) = body.rsplit_once("/compare/")?;
    let (base, _) = link.split_once("...")?;
    // Decode it as a query value, keeping a literal `+` as GitHub leaves it.
    let query = format!("t={}", base.replace('+', "%2B"));
    let (_, tag) = url::form_urlencoded::parse(query.as_bytes()).next()?;
    check_tag(&tag).ok()?;
    Some(tag.into_owned())
}

fn compare_path(owner: &str, repo: &str, base: &str, head: &str) -> Result<String> {
    check_tag(base)?;
    check_tag(head)?;
    let mut url = url::Url::parse("https://github.invalid").map_err(crate::git::io_error)?;
    let basehead = format!("{base}...{head}");
    url.path_segments_mut()
        .map_err(|_| AppError::new("invalid_request", "Enter a valid tag name."))?
        .push("compare")
        .extend(basehead.split('/'));
    Ok(format!(
        "{}{}",
        repo_path(Some(owner), Some(repo))?,
        url.path()
    ))
}

/// One line per commit, leaving out merges, whose changes are listed already.
fn commit_lines(commits: &[Value]) -> Vec<String> {
    commits
        .iter()
        .filter(|commit| commit["parents"].as_array().is_none_or(|p| p.len() <= 1))
        .filter_map(|commit| {
            let sha = commit["sha"].as_str()?;
            let subject = commit["commit"]["message"].as_str()?.lines().next()?.trim();
            let short = sha.get(..7)?;
            (!subject.is_empty()).then(|| format!("* {subject} ({short})"))
        })
        .collect()
}

/// GitHub's notes with the commits listed above its changelog link.
fn with_commits(body: &str, lines: &[String], more: usize) -> Option<String> {
    if lines.is_empty() {
        return None;
    }
    let mut text = format!("## What's Changed\n{}", lines.join("\n"));
    match more {
        0 => {}
        1 => text.push_str("\n* …and 1 more commit"),
        _ => text.push_str(&format!("\n* …and {more} more commits")),
    }
    let body = body.trim();
    if !body.is_empty() {
        text.push_str("\n\n");
        text.push_str(body);
    }
    Some(text)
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
    fn notes_list_commits_when_github_lists_no_pull_requests() {
        let link = "**Full Changelog**: https://github.com/cat/kitten/compare/v1.0.6...v1.0.7";
        assert!(!lists_changes(link));
        assert!(lists_changes(&format!(
            "## What's Changed\n* Fix by @cat in https://x/pull/1\n\n{link}"
        )));
        assert_eq!(previous_tag(link).as_deref(), Some("v1.0.6"));
        assert_eq!(
            previous_tag("https://h/cat/kitten/compare/app/v1%231...app/v2").as_deref(),
            Some("app/v1#1")
        );
        assert_eq!(
            previous_tag("https://h/c/k/compare/v1+b...v2").as_deref(),
            Some("v1+b")
        );
        assert_eq!(
            previous_tag("https://github.com/cat/kitten/commits/v1.0.0"),
            None
        );
        assert_eq!(previous_tag("https://h/c/k/compare/-x...v2"), None);
        assert_eq!(
            compare_path("cat", "kitten", "app/v1#1", "main").unwrap(),
            "/repos/cat/kitten/compare/app/v1%231...main"
        );
        assert!(compare_path("cat", "kitten", "v1", "a b").is_err());

        let commit = |sha: &str, message: &str, parents: usize| json!({"sha":sha,"commit":{"message":message},"parents":vec![json!({}); parents]});
        let lines = commit_lines(&[
            commit(
                "962b96a0000000000000000000000000000000000",
                "Allow reactions\n\nBody",
                1,
            ),
            commit(
                "94cd7bb0000000000000000000000000000000000",
                "Merge branch 'x'",
                2,
            ),
            commit("626ffd80000000000000000000000000000000000", "  ", 1),
            commit(
                "215ae4c0000000000000000000000000000000000",
                "Announce updates",
                1,
            ),
        ]);
        assert_eq!(
            lines,
            [
                "* Allow reactions (962b96a)",
                "* Announce updates (215ae4c)"
            ]
        );
        assert_eq!(
            with_commits(link, &lines, 2).unwrap(),
            format!(
                "## What's Changed\n* Allow reactions (962b96a)\n* Announce updates (215ae4c)\n\
                 * …and 2 more commits\n\n{link}"
            )
        );
        assert_eq!(with_commits(link, &[], 0), None);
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
