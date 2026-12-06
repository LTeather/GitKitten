//! Asking GitKitten to open something from outside: a folder on the command
//! line, or a link such as GitHub's "Open with GitHub Desktop". A request only
//! names what to show. Cloning and switching branches stay the user's choice.

use crate::{
    git::{self, AppError, Result},
    github,
};
use serde::Serialize;
use std::path::Path;
use tauri::{AppHandle, Emitter, Manager};
use url::Url;

/// The scheme of GitHub's own links, which GitHub Desktop handles by default.
const GITHUB_SCHEME: &str = "x-github-client";
const SCHEMES: [&str; 3] = ["gitkitten", "gitkitten-local", GITHUB_SCHEME];

#[derive(Debug, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum OpenRequest {
    Folder {
        path: String,
    },
    Repository {
        owner: String,
        repo: String,
        url: String,
        branch: Option<String>,
        pull: Option<u32>,
    },
    /// Something that cannot be opened, and why.
    Invalid {
        message: String,
    },
}

/// The request in a program's arguments, the first being the program itself.
pub fn from_args(args: &[String], cwd: &Path) -> Option<OpenRequest> {
    let argument = args.get(1).filter(|argument| !argument.is_empty())?;
    if argument.starts_with('-') {
        return None;
    }
    if let Some((scheme, _)) = argument.split_once("://") {
        if SCHEMES
            .iter()
            .any(|known| known.eq_ignore_ascii_case(scheme))
        {
            return Some(from_link(argument));
        }
    }
    let path = cwd.join(argument);
    Some(OpenRequest::Folder {
        path: std::path::absolute(&path)
            .unwrap_or(path)
            .to_string_lossy()
            .into_owned(),
    })
}

/// A link such as `x-github-client://openRepo/https://github.com/cat/kitten?branch=main`.
fn from_link(link: &str) -> OpenRequest {
    parse_link(link).unwrap_or_else(|| OpenRequest::Invalid {
        message: "GitKitten can only open links to repositories on the GitHub server you use."
            .into(),
    })
}
fn parse_link(link: &str) -> Option<OpenRequest> {
    let link = Url::parse(link).ok()?;
    if !link.host_str()?.eq_ignore_ascii_case("openrepo") {
        return None;
    }
    let target = link.path().trim_start_matches('/');
    if !target.starts_with("https://") {
        return None;
    }
    let (owner, repo) = github::parse_remote(target)?;
    let value = |name: &str| {
        link.query_pairs()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.into_owned())
    };
    Some(OpenRequest::Repository {
        url: format!("https://{}/{owner}/{repo}.git", github::host()),
        owner,
        repo,
        // Only ever compared with branches the repository has.
        branch: value("branch")
            .filter(|name| !name.is_empty() && name.len() <= 255)
            .filter(|name| !name.chars().any(char::is_control)),
        pull: value("pr")
            .and_then(|number| number.parse().ok())
            .filter(|number| *number > 0),
    })
}

/// What macOS was asked to open: links, and folders from `open -a GitKitten`.
#[cfg(target_os = "macos")]
pub fn from_url(url: &Url) -> OpenRequest {
    match url.to_file_path() {
        Ok(path) if url.scheme() == "file" => OpenRequest::Folder {
            path: path.to_string_lossy().into_owned(),
        },
        _ => from_link(url.as_str()),
    }
}

/// Keep a request until the window asks for it, and bring the window to the front.
pub fn deliver(app: &AppHandle, request: Option<OpenRequest>) {
    if let Some(request) = request {
        if let Ok(mut pending) = app.state::<Pending>().0.lock() {
            *pending = Some(request);
        }
        let _ = app.emit("open-request", ());
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}
#[derive(Default)]
pub struct Pending(pub std::sync::Mutex<Option<OpenRequest>>);

/// Whether GitHub's "Open with GitHub Desktop" links can and do open GitKitten.
/// macOS only lets the installed package declare such links.
#[derive(Serialize)]
pub struct GitHubLinks {
    supported: bool,
    enabled: bool,
}
pub fn github_links(app: &AppHandle) -> GitHubLinks {
    use tauri_plugin_deep_link::DeepLinkExt;
    let supported = cfg!(any(windows, target_os = "linux"));
    GitHubLinks {
        supported,
        enabled: supported
            && app
                .deep_link()
                .is_registered(GITHUB_SCHEME)
                .unwrap_or(false),
    }
}
pub fn set_github_links(app: &AppHandle, enabled: bool) -> Result<()> {
    use tauri_plugin_deep_link::DeepLinkExt;
    let now = github_links(app);
    if !now.supported {
        return Err(AppError::new(
            "unsupported",
            "This system does not let GitKitten take over these links.",
        ));
    }
    if enabled == now.enabled {
        return Ok(());
    }
    if enabled {
        return app
            .deep_link()
            .register(GITHUB_SCHEME)
            .map_err(git::io_error);
    }
    // The plugin would also remove a registration made for every user, which
    // belongs to another program. Only this user's entry is GitKitten's.
    #[cfg(windows)]
    return windows_registry::CURRENT_USER
        .remove_tree(format!("Software\\Classes\\{GITHUB_SCHEME}"))
        .map_err(git::io_error);
    #[cfg(not(windows))]
    app.deep_link()
        .unregister(GITHUB_SCHEME)
        .map_err(git::io_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open(argument: &str) -> Option<OpenRequest> {
        let cwd = std::env::temp_dir();
        from_args(&["gitkitten".into(), argument.into()], &cwd)
    }
    fn repository(branch: Option<&str>, pull: Option<u32>) -> Option<OpenRequest> {
        Some(OpenRequest::Repository {
            owner: "cat".into(),
            repo: "kitten".into(),
            url: "https://github.com/cat/kitten.git".into(),
            branch: branch.map(Into::into),
            pull,
        })
    }

    #[test]
    fn folders_are_resolved_from_where_the_command_ran() {
        let cwd = std::env::temp_dir();
        let folder = |path: &Path| {
            Some(OpenRequest::Folder {
                path: std::path::absolute(path)
                    .unwrap()
                    .to_string_lossy()
                    .into_owned(),
            })
        };
        assert_eq!(open("kitten"), folder(&cwd.join("kitten")));
        assert_eq!(open(cwd.to_str().unwrap()), folder(&cwd));
        assert_eq!(open("--flag"), None);
        assert_eq!(open(""), None);
        assert_eq!(from_args(&["gitkitten".into()], &cwd), None);
    }

    #[test]
    fn repository_links_name_a_repository_branch_and_pull_request() {
        let link = "x-github-client://openRepo/https://github.com/cat/kitten";
        assert_eq!(open(link), repository(None, None));
        assert_eq!(
            open("gitkitten://openrepo/https://github.com/cat/kitten.git"),
            repository(None, None)
        );
        assert_eq!(
            open(&format!("{link}?branch=feature%2Fboard&pr=7")),
            repository(Some("feature/board"), Some(7))
        );
        assert_eq!(
            open(&format!("{link}?branch=a%0Ab&pr=-1")),
            repository(None, None)
        );
    }

    #[test]
    fn other_links_are_refused() {
        for link in [
            "x-github-client://openRepo/https://evil.example/cat/kitten",
            "x-github-client://openRepo/git@github.com:cat/kitten.git",
            "x-github-client://openRepo/https://github.com/cat/../kitten",
            "x-github-client://openRepo/file:///etc",
            "x-github-client://openLocalRepo/C:/kitten",
            "gitkitten://",
        ] {
            assert!(
                matches!(open(link), Some(OpenRequest::Invalid { .. })),
                "{link}"
            );
        }
    }
}
