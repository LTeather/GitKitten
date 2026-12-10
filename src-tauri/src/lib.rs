mod app_menu;
#[cfg(windows)]
mod background;
mod branch_cleanup;
mod conflicts;
mod credentials;
mod file_actions;
mod git;
mod github;
mod history_tools;
mod image_preview;
mod open_requests;
mod paths;
mod quitting;
mod recovery;
mod repository_watch;
mod selected_commit;
mod starter;
mod templates;
mod transfer;

use git::{AppError, GitService, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::Path,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
};
use tauri::{Emitter, Manager, State};

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default = "default_git")]
    git_executable: String,
    #[serde(default)]
    github_client_id: String,
    /// github.com, or a GitHub Enterprise Server host.
    #[serde(default = "default_github_host")]
    github_host: String,
    #[serde(default)]
    recent_repositories: Vec<String>,
    #[serde(default)]
    theme: ThemeMode,
    #[serde(default = "default_accent")]
    accent_color: String,
    /// Follows the system until it is switched on or off.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    reduced_motion: Option<bool>,
    /// Text size of diffs in pixels, and whether their long lines wrap.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    code_size: Option<u8>,
    #[serde(default)]
    wrap_lines: bool,
    /// Whether diffs show the old and new versions side by side.
    #[serde(default)]
    split_diff: bool,
    /// How large the whole interface is, as a percentage.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    zoom: Option<u16>,
    /// `compact` for tighter rows; otherwise the usual spacing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    density: Option<String>,
    /// Which editor "Open in editor" uses: a known editor or a chosen program.
    #[serde(default = "default_editor")]
    editor: String,
    /// The program for the `custom` editor, started with the file as its argument.
    #[serde(default)]
    editor_path: String,
    /// Notifications as a whole, then each kind of them.
    #[serde(default = "default_notifications")]
    notifications: bool,
    #[serde(default = "default_notifications")]
    notify_reviews: bool,
    #[serde(default = "default_notifications")]
    notify_checks: bool,
    #[serde(default = "default_notifications")]
    notify_actions: bool,
    /// Which results of finished actions are announced.
    #[serde(default = "default_notifications")]
    notify_action_successes: bool,
    #[serde(default = "default_notifications")]
    notify_action_failures: bool,
}
fn default_notifications() -> bool {
    true
}
fn default_github_host() -> String {
    github::DEFAULT_HOST.into()
}
/// Interface sizes Settings offers, as percentages.
const ZOOMS: [u16; 7] = [80, 90, 100, 110, 125, 150, 175];
fn default_editor() -> String {
    "vscode".into()
}
#[derive(Clone, Default, Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
enum ThemeMode {
    #[default]
    System,
    Light,
    Dark,
}
fn default_accent() -> String {
    "#ad98ff".into()
}
fn normalize_accent(value: &str) -> String {
    if value.len() == 7
        && value.starts_with('#')
        && value[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        value.to_ascii_lowercase()
    } else {
        default_accent()
    }
}
fn default_git() -> String {
    "git".into()
}
struct AppState {
    git: Arc<GitService>,
    github: github::GitHub,
    settings: Mutex<Settings>,
    watcher: Mutex<Option<notify::RecommendedWatcher>>,
    /// Counts requests to watch, so a slow earlier one cannot replace a later one.
    watch_request: AtomicU64,
    prompts: Arc<credentials::CredentialPrompts>,
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T> + Send + 'static,
) -> Result<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(git::io_error)?
}

#[tauri::command]
async fn environment(state: State<'_, AppState>) -> Result<Value> {
    let git = state.git.clone();
    let version = blocking(move || git.text(Path::new("."), &["--version"])).await;
    let settings = state.settings.lock().map_err(git::io_error)?.clone();
    Ok(json!({"settings":settings,"gitVersion":version.as_ref().ok(),"gitError":version.err()}))
}

#[tauri::command]
fn save_settings(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    mut settings: Settings,
) -> Result<()> {
    if settings.git_executable.trim().is_empty() {
        settings.git_executable = default_git();
    }
    settings.accent_color = normalize_accent(&settings.accent_color);
    settings.code_size = settings.code_size.filter(|size| (9..=20).contains(size));
    settings.zoom = settings.zoom.filter(|zoom| ZOOMS.contains(zoom));
    settings.density = settings
        .density
        .filter(|density| density == "compact" || density == "comfortable");
    settings.github_host = github::normalize_host(&settings.github_host)?;
    settings.github_client_id = settings.github_client_id.trim().to_owned();
    if !file_actions::EDITORS.contains(&settings.editor.as_str()) {
        settings.editor = default_editor();
    }
    settings.recent_repositories.truncate(20);
    let directory = app.path().app_config_dir().map_err(git::io_error)?;
    std::fs::create_dir_all(&directory).map_err(git::io_error)?;
    // Write a sibling file first so an interrupted write does not truncate settings.
    let temporary = directory.join("settings.pending.json");
    std::fs::write(
        &temporary,
        serde_json::to_vec_pretty(&settings).map_err(git::io_error)?,
    )
    .map_err(git::io_error)?;
    std::fs::rename(&temporary, directory.join("settings.json")).map_err(git::io_error)?;
    *state.git.executable.lock().map_err(git::io_error)? = settings.git_executable.clone();
    github::set_host(&settings.github_host);
    *state.settings.lock().map_err(git::io_error)? = settings;
    Ok(())
}

#[tauri::command]
async fn repository(state: State<'_, AppState>, path: String) -> Result<git::Snapshot> {
    github::require_sign_in()?;
    let git = state.git.clone();
    blocking(move || git.snapshot(&path)).await
}
/// Background fetch and ahead/behind counts for a project's current branch.
#[tauri::command]
async fn remote_status(
    state: State<'_, AppState>,
    path: String,
    fetch: bool,
) -> Result<git::RemoteStatus> {
    github::require_sign_in()?;
    let git = state.git.clone();
    blocking(move || git.remote_status(&path, fetch)).await
}
#[tauri::command]
async fn history(
    state: State<'_, AppState>,
    path: String,
    limit: usize,
    reference: Option<String>,
    file: Option<String>,
    hidden: Option<Vec<String>>,
) -> Result<Vec<git::Commit>> {
    let git = state.git.clone();
    blocking(move || {
        git.history_hiding(
            &path,
            limit,
            reference.as_deref(),
            file.as_deref(),
            &hidden.unwrap_or_default(),
        )
    })
    .await
}
/// Pull request, issue and commit message templates the repository suggests.
#[tauri::command]
async fn templates(state: State<'_, AppState>, path: String) -> Result<templates::Templates> {
    let git = state.git.clone();
    blocking(move || templates::read(&git, &path)).await
}
#[tauri::command]
async fn merge_count(state: State<'_, AppState>, path: String, reference: String) -> Result<u64> {
    let git = state.git.clone();
    blocking(move || git.merge_count(&path, &reference)).await
}
/// Local branches that were merged or whose remote branch is gone.
#[tauri::command]
async fn stale_branches(
    state: State<'_, AppState>,
    path: String,
) -> Result<branch_cleanup::StaleBranches> {
    let git = state.git.clone();
    blocking(move || git.stale_branches(&path)).await
}
/// Commits the reflog remembers that no branch, tag or remote reaches.
#[tauri::command]
async fn lost_commits(
    state: State<'_, AppState>,
    path: String,
) -> Result<Vec<recovery::LostCommit>> {
    let git = state.git.clone();
    blocking(move || git.lost_commits(&path)).await
}
#[tauri::command]
async fn merge_preflight(
    state: State<'_, AppState>,
    path: String,
    target: String,
) -> Result<git::MergePreflight> {
    github::require_sign_in()?;
    let git = state.git.clone();
    blocking(move || git.merge_preflight(&path, &target)).await
}
#[tauri::command]
async fn github_branch_policy(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    branch: String,
) -> Result<Value> {
    state.github.branch_policy(&owner, &repo, &branch).await
}
#[tauri::command]
async fn github_branch_pull(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    branch: String,
) -> Result<Value> {
    state.github.branch_pull(&owner, &repo, &branch).await
}
#[tauri::command]
async fn blame(
    state: State<'_, AppState>,
    path: String,
    file: String,
    oid: Option<String>,
) -> Result<git::Blame> {
    let git = state.git.clone();
    blocking(move || git.blame(&path, &file, oid.as_deref())).await
}
#[tauri::command]
async fn commit_signature(
    state: State<'_, AppState>,
    path: String,
    oid: String,
) -> Result<Option<git::Signature>> {
    let git = state.git.clone();
    blocking(move || git.signature(&path, &oid)).await
}
#[tauri::command]
async fn commit_details(
    state: State<'_, AppState>,
    path: String,
    oid: String,
) -> Result<git::CommitDetails> {
    let git = state.git.clone();
    blocking(move || git.details(&path, &oid)).await
}
#[tauri::command]
async fn stash_details(
    state: State<'_, AppState>,
    path: String,
    name: String,
) -> Result<git::StashDetails> {
    let git = state.git.clone();
    blocking(move || git.stash_details(&path, &name)).await
}
#[tauri::command]
async fn file_diff(
    state: State<'_, AppState>,
    path: String,
    file: String,
    source: String,
    oid: Option<String>,
    context: Option<u32>,
    ignore_whitespace: Option<bool>,
) -> Result<git::Diff> {
    let git = state.git.clone();
    blocking(move || {
        if context.unwrap_or(3) == 3 && !ignore_whitespace.unwrap_or(false) {
            return git.diff(&path, &file, &source, oid.as_deref());
        }
        git.diff_options(
            &path,
            &file,
            &source,
            oid.as_deref(),
            context.unwrap_or(3),
            ignore_whitespace.unwrap_or(false),
        )
    })
    .await
}
#[tauri::command]
async fn conflict_file(
    state: State<'_, AppState>,
    path: String,
    file: String,
) -> Result<conflicts::ConflictFile> {
    let git = state.git.clone();
    blocking(move || conflicts::read(&git, &path, &file)).await
}
/// Actions whose download or upload can be cancelled.
const CANCELLABLE: [&str; 5] = ["fetch", "pull", "pull_ff_only", "push", "push_force_lease"];
type Transfers = Mutex<HashMap<String, Arc<transfer::Transfer>>>;
/// A transfer the user can cancel by its folder, until this is dropped.
struct ActiveTransfer {
    app: tauri::AppHandle,
    path: String,
    transfer: Arc<transfer::Transfer>,
}
impl ActiveTransfer {
    fn start(app: &tauri::AppHandle, path: &str) -> Self {
        let (events, folder) = (app.clone(), path.to_owned());
        let transfer = transfer::Transfer::new(move |progress| {
            let _ = events.emit(
                "transfer-progress",
                json!({"path":folder,"progress":progress}),
            );
        });
        if let Ok(mut transfers) = app.state::<Transfers>().lock() {
            transfers.insert(path.to_owned(), transfer.clone());
        }
        Self {
            app: app.clone(),
            path: path.to_owned(),
            transfer,
        }
    }
}
impl Drop for ActiveTransfer {
    fn drop(&mut self) {
        if let Ok(mut transfers) = self.app.state::<Transfers>().lock() {
            // A newer transfer for the same folder keeps its place.
            if transfers
                .get(&self.path)
                .is_some_and(|current| Arc::ptr_eq(current, &self.transfer))
            {
                transfers.remove(&self.path);
            }
        }
    }
}
/// Stop a folder's clone, fetch, pull or push. False when it is too late to.
#[tauri::command]
async fn cancel_transfer(transfers: State<'_, Transfers>, path: String) -> Result<bool> {
    let transfer = transfers.lock().map_err(git::io_error)?.get(&path).cloned();
    match transfer {
        Some(transfer) => blocking(move || transfer.cancel()).await,
        None => Ok(false),
    }
}
#[tauri::command]
async fn mutate(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    path: String,
    request: git::Mutation,
) -> Result<String> {
    let git = state.git.clone();
    let action = request.action.clone();
    let _working = quitting::begin(&app, &action);
    app.emit(
        "operation-progress",
        json!({"path":path,"action":action,"running":true}),
    )
    .map_err(git::io_error)?;
    let root = path.clone();
    let active = CANCELLABLE
        .contains(&action.as_str())
        .then(|| ActiveTransfer::start(&app, &path));
    let transfer = active.as_ref().map(|active| active.transfer.clone());
    let result = blocking(move || match transfer {
        Some(transfer) => transfer.during(|| git.mutate(&root, request)),
        None => git.mutate(&root, request),
    })
    .await;
    drop(active);
    let _ = app.emit(
        "operation-progress",
        json!({"path":path,"action":action,"running":false}),
    );
    let _ = app.emit("repository-changed", &path);
    result
}

#[tauri::command]
async fn compare(
    state: State<'_, AppState>,
    path: String,
    base: String,
    head: Option<String>,
    direct: Option<bool>,
) -> Result<git::Comparison> {
    let git = state.git.clone();
    blocking(move || git.compare(&path, &base, head.as_deref(), direct.unwrap_or(false))).await
}
#[tauri::command]
async fn linked(state: State<'_, AppState>, path: String) -> Result<git::Linked> {
    let git = state.git.clone();
    blocking(move || git.linked(&path)).await
}
#[tauri::command]
async fn signing(state: State<'_, AppState>) -> Result<git::Signing> {
    let git = state.git.clone();
    blocking(move || Ok(git.signing(&["--global"]))).await
}
#[tauri::command]
async fn save_signing(state: State<'_, AppState>, signing: git::Signing) -> Result<()> {
    let git = state.git.clone();
    blocking(move || git.set_signing(&["--global"], &signing)).await
}
#[tauri::command]
async fn identity(state: State<'_, AppState>) -> Result<git::Identity> {
    let git = state.git.clone();
    blocking(move || Ok(git.identity(&["--global"]))).await
}
#[tauri::command]
async fn save_identity(state: State<'_, AppState>, identity: git::Identity) -> Result<()> {
    let git = state.git.clone();
    blocking(move || git.set_identity(&["--global"], &identity)).await
}
/// The folder or link GitKitten was last asked to open, handed over once.
#[tauri::command]
fn open_request(
    pending: State<'_, open_requests::Pending>,
) -> Result<Option<open_requests::OpenRequest>> {
    Ok(pending.0.lock().map_err(git::io_error)?.take())
}
#[tauri::command]
async fn github_links(app: tauri::AppHandle) -> Result<open_requests::GitHubLinks> {
    blocking(move || Ok(open_requests::github_links(&app))).await
}
#[tauri::command]
async fn save_github_links(app: tauri::AppHandle, enabled: bool) -> Result<()> {
    blocking(move || open_requests::set_github_links(&app, enabled)).await
}
#[tauri::command]
async fn create_repository(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    destination: String,
    remote: Option<String>,
    files: Option<starter::StarterFiles>,
) -> Result<git::Created> {
    github::require_sign_in()?;
    let git = state.git.clone();
    let _working = quitting::begin(&app, if remote.is_some() { "clone" } else { "create" });
    // Templates first: a failed download leaves nothing behind.
    let files = files.unwrap_or_default();
    let gitignore = match &files.gitignore {
        Some(name) => Some(state.github.template("gitignores", name).await?),
        None => None,
    };
    let license = match &files.license {
        Some(key) => Some(state.github.template("licenses", key).await?),
        None => None,
    };
    let active = ActiveTransfer::start(&app, &destination);
    let transfer = active.transfer.clone();
    blocking(move || {
        if let Some(remote) = remote {
            let allowed = remote.starts_with("https://")
                || remote.starts_with("ssh://")
                || remote.starts_with("git@");
            if !allowed || remote.chars().any(char::is_control) {
                return Err(AppError::new(
                    "invalid_remote",
                    "Use an HTTPS or SSH clone URL.",
                ));
            }
            return transfer.during(|| git.clone_repository(&remote, &destination));
        }
        let target = Path::new(&destination);
        std::fs::create_dir_all(target).map_err(git::io_error)?;
        git.run(target, &["init", "-b", "main"])?;
        let root = git.root(&destination)?;
        let mut starters = Vec::new();
        if files.readme {
            let name = root.file_name().unwrap_or_default().to_string_lossy();
            starters.push(("README.md", format!("# {name}\n")));
        }
        starters.extend(gitignore.map(|text| (".gitignore", text)));
        starters.extend(license.map(|text| {
            (
                "LICENSE",
                starter::license_for(&text, &git.identity(&[]).name),
            )
        }));
        starter::write(&root, &starters)?;
        Ok(git::Created {
            path: root.to_string_lossy().into(),
            submodule_error: None,
        })
    })
    .await
}

#[tauri::command]
async fn watch_repository(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    // Without one, stop watching.
    path: Option<String>,
) -> Result<()> {
    let request = state.watch_request.fetch_add(1, Ordering::SeqCst) + 1;
    let Some(path) = path else {
        state.watcher.lock().map_err(git::io_error)?.take();
        return Ok(());
    };
    // Git and large folders take a while, which must not hold up the window.
    blocking(move || start_watching(app, path, request)).await
}
fn start_watching(app: tauri::AppHandle, path: String, request: u64) -> Result<()> {
    let state = app.state::<AppState>();
    let root = state.git.root(&path)?;
    let git_dirs = ["--absolute-git-dir", "--git-common-dir"]
        .iter()
        .map(|kind| {
            let dir = state
                .git
                .text(&root, &["rev-parse", "--path-format=absolute", kind])?;
            std::fs::canonicalize(dir).map_err(git::io_error)
        })
        .collect::<Result<Vec<_>>>()?;
    let emitter = app.clone();
    let watcher = repository_watch::watch(state.git.clone(), root, git_dirs, move |change| {
        let event = match change {
            repository_watch::Change::Files => "working-files-changed",
            repository_watch::Change::Repository => "repository-changed",
        };
        let _ = emitter.emit(event, &path);
    })?;
    let mut current = state.watcher.lock().map_err(git::io_error)?;
    if state.watch_request.load(Ordering::SeqCst) == request {
        *current = Some(watcher);
    }
    Ok(())
}

#[tauri::command]
async fn github_begin(state: State<'_, AppState>) -> Result<github::DeviceLogin> {
    // An Enterprise Server needs an OAuth app registered on that server.
    if github::host() != github::DEFAULT_HOST {
        let client_id = state
            .settings
            .lock()
            .map_err(git::io_error)?
            .github_client_id
            .clone();
        if client_id.is_empty() {
            return Err(AppError::new(
                "github_setup",
                "Enter the client ID of an OAuth app on your GitHub Enterprise server, with device flow enabled.",
            ));
        }
        return state.github.begin(client_id).await;
    }
    // Public application identity is release configuration, never user-facing setup.
    let client_id = std::env::var("GITKITTEN_GITHUB_CLIENT_ID")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .or_else(|| {
            option_env!("GITKITTEN_GITHUB_CLIENT_ID")
                .filter(|value| !value.trim().is_empty())
                .map(str::to_owned)
        })
        .unwrap_or_else(|| github::CLIENT_ID.to_owned());
    state.github.begin(client_id).await
}
#[tauri::command]
fn github_cancel(state: State<'_, AppState>) -> Result<()> {
    state.github.cancel()
}
#[tauri::command]
async fn github_poll(state: State<'_, AppState>) -> Result<Value> {
    state.github.poll().await
}
#[tauri::command]
fn github_sign_out(state: State<'_, AppState>) -> Result<()> {
    state.github.sign_out()
}
#[tauri::command]
async fn github_get(
    state: State<'_, AppState>,
    resource: String,
    page: u32,
    owner: Option<String>,
    repo: Option<String>,
    number: Option<u64>,
) -> Result<Value> {
    state
        .github
        .get(&resource, page, owner.as_deref(), repo.as_deref(), number)
        .await
}
#[tauri::command]
async fn author_avatars(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    from: Option<String>,
) -> Result<std::collections::HashMap<String, String>> {
    state
        .github
        .author_avatars(&owner, &repo, from.as_deref())
        .await
}
#[tauri::command]
async fn author_avatar(state: State<'_, AppState>, email: String) -> Result<Option<String>> {
    state.github.author_avatar(&email).await
}
#[tauri::command]
async fn commit_github(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    oid: String,
) -> Result<github::CommitGitHub> {
    state.github.commit_github(&owner, &repo, &oid).await
}
#[tauri::command]
async fn search_history(
    state: State<'_, AppState>,
    path: String,
    query: String,
    content: Option<bool>,
    filter: Option<git::HistoryFilter>,
) -> Result<Vec<git::Commit>> {
    let git = state.git.clone();
    let filter = filter.unwrap_or_default();
    blocking(move || git.search_history_filtered(&path, &query, content.unwrap_or(false), &filter))
        .await
}
#[tauri::command]
async fn commit_patch(state: State<'_, AppState>, path: String, oid: String) -> Result<String> {
    let git = state.git.clone();
    blocking(move || git.commit_patch(&path, &oid)).await
}
#[tauri::command]
async fn unpushed_tags(state: State<'_, AppState>, path: String) -> Result<Vec<String>> {
    let git = state.git.clone();
    blocking(move || git.unpushed_tags(&path)).await
}
#[tauri::command]
async fn github_checks(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    sha: String,
) -> Result<Vec<github::Check>> {
    state.github.checks(&owner, &repo, &sha).await
}
#[tauri::command]
async fn github_create_repository(
    state: State<'_, AppState>,
    name: String,
    description: String,
    private: bool,
) -> Result<github::CreatedRepository> {
    state
        .github
        .create_repository(&name, &description, private)
        .await
}
fn chosen_editor(state: &AppState) -> Result<file_actions::Editor> {
    let settings = state.settings.lock().map_err(git::io_error)?;
    Ok(file_actions::Editor {
        // An editor GitKitten no longer offers opens the default one.
        kind: if file_actions::EDITORS.contains(&settings.editor.as_str()) {
            settings.editor.clone()
        } else {
            default_editor()
        },
        path: settings.editor_path.clone(),
    })
}
/// Show the repository's folder in the file manager, or open it in the editor.
#[tauri::command]
async fn open_folder(state: State<'_, AppState>, path: String, action: String) -> Result<()> {
    github::require_sign_in()?;
    let git = state.git.clone();
    let editor = chosen_editor(&state)?;
    blocking(move || file_actions::open_folder(&git, &path, &action, &editor)).await
}
/// Enable the menu bar's available actions. Only macOS has the menu.
#[tauri::command]
fn set_menu_actions(app: tauri::AppHandle, actions: Vec<String>) -> Result<()> {
    app_menu::set_available(&app, &actions).map_err(|error| AppError::new("menu", error))
}
#[tauri::command]
async fn file_action(
    state: State<'_, AppState>,
    path: String,
    file: String,
    action: String,
    line: Option<u32>,
) -> Result<()> {
    github::require_sign_in()?;
    let git = state.git.clone();
    let editor = chosen_editor(&state)?;
    blocking(move || file_actions::open_file(&git, &path, &file, &action, &editor, line)).await
}
#[tauri::command]
async fn open_terminal(state: State<'_, AppState>, path: String) -> Result<()> {
    github::require_sign_in()?;
    let git = state.git.clone();
    blocking(move || file_actions::open_terminal(&git, &path)).await
}
#[tauri::command]
async fn github_pull(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    request: github::PullAction,
) -> Result<Value> {
    state.github.write(&owner, &repo, request).await
}
/// Which files of a pull request the signed-in person marked as viewed.
#[tauri::command]
async fn github_viewed_files(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u32,
) -> Result<Value> {
    state.github.viewed_files(&owner, &repo, number).await
}
#[tauri::command]
async fn github_issue(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    request: github::IssueAction,
) -> Result<Value> {
    state.github.write_issue(&owner, &repo, request).await
}
/// Edit, delete or react to a comment, or resolve a review thread.
#[tauri::command]
async fn github_comment(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    request: github::CommentAction,
) -> Result<Value> {
    state.github.write_comment(&owner, &repo, request).await
}
/// The account's own reactions in a conversation, and its review threads.
#[tauri::command]
async fn github_talk(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u64,
) -> Result<github::Talk> {
    state.github.talk(&owner, &repo, number).await
}
#[tauri::command]
async fn github_release(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    request: github::ReleaseAction,
) -> Result<Value> {
    state.github.write_release(&owner, &repo, request).await
}
/// Whether GitHub has a tag, which a local one may not have been pushed as.
#[tauri::command]
async fn github_has_tag(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    tag: String,
) -> Result<bool> {
    state.github.has_tag(&owner, &repo, &tag).await
}
#[tauri::command]
async fn github_search_issues(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    filter: github::IssueFilter,
    page: u32,
) -> Result<Value> {
    state
        .github
        .search_issues(&owner, &repo, &filter, page)
        .await
}
#[tauri::command]
async fn github_search_pulls(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    filter: github::PullFilter,
    page: u32,
) -> Result<Value> {
    state
        .github
        .search_pulls(&owner, &repo, &filter, page)
        .await
}
#[tauri::command]
async fn github_alerts(state: State<'_, AppState>) -> Result<github::Alerts> {
    state.github.alerts().await
}
/// What on GitHub is waiting for the signed-in person, read when the inbox opens.
#[tauri::command]
async fn github_inbox(state: State<'_, AppState>) -> Result<github::Inbox> {
    state.github.inbox().await
}
/// A repository's open Dependabot and code scanning alerts. Only reads.
#[tauri::command]
async fn github_security(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
) -> Result<github::Security> {
    state.github.security(&owner, &repo).await
}
/// How many commits a pull request's base branch has that its head lacks.
#[tauri::command]
async fn github_behind(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    base: String,
    head: String,
) -> Result<u64> {
    state.github.behind(&owner, &repo, &base, &head).await
}
#[tauri::command]
async fn github_started_runs(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    login: String,
) -> Result<Vec<github::Run>> {
    state.github.started_runs(&owner, &repo, &login).await
}
/// Show a desktop notification.
#[tauri::command]
async fn notify(app: tauri::AppHandle, title: String, body: String) -> Result<()> {
    use tauri_plugin_notification::NotificationExt;
    let short = |text: String| text.chars().take(200).collect::<String>();
    app.notification()
        .builder()
        .title(short(title))
        .body(short(body))
        .show()
        .map_err(git::io_error)
}
#[tauri::command]
async fn github_run(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    request: github::RunAction,
) -> Result<Value> {
    state.github.write_run(&owner, &repo, request).await
}
#[tauri::command]
async fn github_workflow_file(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    file: String,
    branch: String,
) -> Result<Option<String>> {
    state
        .github
        .workflow_file(&owner, &repo, &file, &branch)
        .await
}
#[tauri::command]
async fn github_job_log(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    job: u64,
) -> Result<github::JobLog> {
    state.github.job_log(&owner, &repo, job).await
}
#[tauri::command]
async fn github_remote(state: State<'_, AppState>, path: String) -> Result<Value> {
    let git = state.git.clone();
    blocking(move || {
        let root = git.root(&path)?;
        for remote in git.text(&root, &["remote"])?.lines() {
            let url = git.text(&root, &["remote", "get-url", remote])?;
            if let Some((owner, repo)) = github::parse_remote(&url) {
                let web = format!("https://{}/{owner}/{repo}", github::host());
                return Ok(json!({"owner":owner,"repo":repo,"remote":remote,"webUrl":web}));
            }
        }
        Ok(Value::Null)
    })
    .await
}
#[tauri::command]
async fn checkout_pr(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    path: String,
    remote: String,
    number: u32,
) -> Result<()> {
    let git = state.git.clone();
    let _working = quitting::begin(&app, "checkout");
    blocking(move || {
        let root = git.root(&path)?;
        let lock = git.lock_for(&root)?;
        let _guard = lock.lock().map_err(git::io_error)?;
        let snapshot = git.snapshot(&path)?;
        if snapshot.operation.is_some() || !snapshot.files.is_empty() {
            return Err(AppError::new(
                "dirty_worktree",
                "Commit or stash changes before checking out a PR.",
            ));
        }
        if number == 0 || !snapshot.remotes.contains(&remote) {
            return Err(AppError::new("invalid_request", "Invalid PR or remote."));
        }
        let url = git.text(&root, &["remote", "get-url", &remote])?;
        if github::parse_remote(&url).is_none() {
            return Err(AppError::new(
                "invalid_remote",
                "Choose a remote on the GitHub server you signed in to.",
            ));
        }
        // Never reset an existing local PR branch; fetching only updates a remote-tracking ref.
        let tracking = format!("refs/remotes/{remote}/pull/{number}");
        git.run(
            &root,
            &[
                "fetch",
                &remote,
                &format!("+refs/pull/{number}/head:{tracking}"),
            ],
        )?;
        let branch = format!("pr/{number}");
        if git
            .run(
                &root,
                &["show-ref", "--verify", &format!("refs/heads/{branch}")],
            )
            .is_ok()
        {
            git.run(&root, &["switch", &branch])?;
        } else {
            git.run(&root, &["switch", "--no-track", "-c", &branch, &tracking])?;
        }
        Ok(())
    })
    .await
}
#[tauri::command]
fn open_url(url: String) -> Result<()> {
    let parsed = url::Url::parse(&url).map_err(git::io_error)?;
    let host = parsed.host_str().map(|name| match parsed.port() {
        Some(port) => format!("{name}:{port}"),
        None => name.to_owned(),
    });
    if parsed.scheme() != "https"
        || (host.as_deref() != Some(github::DEFAULT_HOST) && host != Some(github::host()))
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err(AppError::new(
            "invalid_url",
            "Only HTTPS links to your GitHub server can be opened.",
        ));
    }
    open::that(url).map_err(git::io_error)
}
/// Open a web link the user confirmed after seeing its full address.
#[tauri::command]
fn open_external(url: String) -> Result<()> {
    open::that(external_url(&url)?.as_str()).map_err(git::io_error)
}
fn external_url(url: &str) -> Result<url::Url> {
    url::Url::parse(url)
        .ok()
        .filter(|url| {
            matches!(url.scheme(), "https" | "http")
                && url.host_str().is_some()
                && url.username().is_empty()
                && url.password().is_none()
        })
        .ok_or_else(|| AppError::new("invalid_url", "Only web links can be opened."))
}
#[tauri::command]
fn credential_answer(state: State<'_, AppState>, id: String, value: Option<String>) -> Result<()> {
    state.prompts.answer(&id, value)
}

pub fn run_askpass() -> bool {
    if std::env::args().nth(1).as_deref() != Some("--gitkitten-askpass") {
        return false;
    }
    if credentials::run_helper().is_err() {
        std::process::exit(1);
    }
    true
}

#[tauri::command]
fn updater_configured(app: tauri::AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|config| config.get("pubkey"))
        .and_then(Value::as_str)
        .is_some_and(|key| !key.trim().is_empty())
}

pub fn run() {
    let mut builder = tauri::Builder::default()
        .manage(open_requests::Pending::default())
        .manage(Transfers::default())
        .manage(quitting::Running::default())
        .on_window_event(|window, event| {
            #[cfg(windows)]
            background::window_event(window, event);
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if !quitting::allowed(window.app_handle()) {
                    api.prevent_close();
                }
            }
        });
    // A second start hands its folder or link to the running app. Development
    // builds share the installed app's identifier, so they start regardless.
    if !cfg!(debug_assertions) {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            open_requests::deliver(app, open_requests::from_args(&args, Path::new(&cwd)));
        }));
    }
    if cfg!(target_os = "macos") {
        builder = builder.menu(app_menu::build).on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if id == app_menu::QUIT {
                if quitting::allowed(app) {
                    app.exit(0);
                }
            } else if app_menu::is_action(id) {
                let _ = app.emit("menu-action", id);
            }
        });
    }
    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        .setup(|app| {
            // The window starts hidden so restored size and position apply before it
            // appears. Visibility is not restored: a state saved while hidden (for
            // example on macOS quit) would otherwise keep every later launch invisible.
            if let Some(window) = app.get_webview_window("main") {
                window.show()?;
                let _ = window.set_focus();
            }
            let settings_path = app.path().app_config_dir()?.join("settings.json");
            let mut settings: Settings = std::fs::read(settings_path)
                .ok()
                .and_then(|s| serde_json::from_slice(&s).ok())
                .unwrap_or_else(|| Settings {
                    git_executable: default_git(),
                    notifications: default_notifications(),
                    notify_reviews: default_notifications(),
                    notify_checks: default_notifications(),
                    notify_actions: default_notifications(),
                    notify_action_successes: default_notifications(),
                    notify_action_failures: default_notifications(),
                    ..Default::default()
                });
            settings.accent_color = normalize_accent(&settings.accent_color);
            settings.code_size = settings.code_size.filter(|size| (9..=20).contains(size));
            settings.github_host = github::normalize_host(&settings.github_host)
                .unwrap_or_else(|_| default_github_host());
            github::set_host(&settings.github_host);
            github::set_token_service(&app.config().identifier);
            let git = Arc::new(GitService::new(settings.git_executable.clone()));
            let prompts = Arc::new(credentials::CredentialPrompts::default());
            // If the credential bridge cannot start, normal credential helpers still work.
            if let Ok(bridge) = credentials::start(app.handle().clone(), prompts.clone()) {
                *git.askpass.lock().expect("askpass mutex") = Some(bridge);
            }
            app.manage(AppState {
                git,
                github: github::GitHub::default(),
                settings: Mutex::new(settings),
                watcher: Mutex::new(None),
                watch_request: AtomicU64::new(0),
                prompts,
            });
            // Links are checked against the GitHub server set above.
            let args: Vec<String> = std::env::args_os()
                .map(|argument| argument.to_string_lossy().into_owned())
                .collect();
            let cwd = std::env::current_dir().unwrap_or_default();
            if let Some(request) = open_requests::from_args(&args, &cwd) {
                open_requests::deliver(app.handle(), Some(request));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            environment,
            updater_configured,
            save_settings,
            repository,
            remote_status,
            history,
            templates,
            merge_count,
            merge_preflight,
            stale_branches,
            lost_commits,
            github_branch_policy,
            github_branch_pull,
            blame,
            commit_details,
            commit_signature,
            stash_details,
            file_diff,
            conflict_file,
            mutate,
            cancel_transfer,
            quitting::quit,
            create_repository,
            signing,
            save_signing,
            identity,
            save_identity,
            open_request,
            github_links,
            save_github_links,
            compare,
            linked,
            watch_repository,
            github_begin,
            github_poll,
            github_cancel,
            github_sign_out,
            github_get,
            github_pull,
            github_viewed_files,
            github_issue,
            github_comment,
            github_talk,
            github_release,
            github_has_tag,
            github_run,
            github_job_log,
            github_workflow_file,
            commit_github,
            github_checks,
            search_history,
            commit_patch,
            unpushed_tags,
            github_create_repository,
            author_avatars,
            author_avatar,
            file_action,
            open_folder,
            set_menu_actions,
            open_terminal,
            github_remote,
            checkout_pr,
            open_url,
            open_external,
            github_search_issues,
            github_search_pulls,
            github_alerts,
            github_inbox,
            github_security,
            github_behind,
            github_started_runs,
            notify,
            credential_answer
        ])
        .build(tauri::generate_context!())
        .expect("Unable to start GitKitten")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                open_requests::deliver(_app, urls.first().map(open_requests::from_url));
            }
        });
}

#[cfg(test)]
mod appearance_tests {
    use super::*;
    #[test]
    fn legacy_settings_keep_values_and_receive_appearance_defaults() {
        let settings: Settings = serde_json::from_str(
            r#"{"gitExecutable":"custom-git","recentRepositories":["/repo"]}"#,
        )
        .unwrap();
        assert_eq!(settings.git_executable, "custom-git");
        assert_eq!(settings.theme, ThemeMode::System);
        assert_eq!(settings.accent_color, default_accent());
        assert_eq!(settings.reduced_motion, None);
        assert!(settings.code_size.is_none() && !settings.wrap_lines && !settings.split_diff);
        assert!(settings.zoom.is_none() && settings.density.is_none());
        assert_eq!(settings.recent_repositories, vec!["/repo"]);
        assert!(settings.notifications && settings.notify_reviews);
        assert!(settings.notify_checks && settings.notify_actions);
        assert!(settings.notify_action_successes && settings.notify_action_failures);
    }
    #[test]
    fn confirmed_links_must_be_plain_web_addresses() {
        assert!(external_url("https://example.com/docs?a=1#b").is_ok());
        for url in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "https://github.com@evil.example/",
            "ms-settings:",
            "/relative",
        ] {
            assert!(external_url(url).is_err(), "{url}");
        }
    }
    #[test]
    fn appearance_round_trips_and_validates_accent() {
        let settings: Settings = serde_json::from_str(
            r##"{"theme":"light","accentColor":"#ABCDEF","reducedMotion":false,"codeSize":13,"wrapLines":true,"splitDiff":true}"##,
        )
        .unwrap();
        let json = serde_json::to_value(&settings).unwrap();
        assert_eq!(json["theme"], "light");
        assert_eq!(json["reducedMotion"], false);
        assert_eq!(json["codeSize"], 13);
        assert_eq!(json["wrapLines"], true);
        assert_eq!(json["splitDiff"], true);
        assert_eq!(normalize_accent(&settings.accent_color), "#abcdef");
        assert_eq!(normalize_accent("invalid"), default_accent());
        assert_eq!(normalize_accent("#é1234"), default_accent());
    }
}
