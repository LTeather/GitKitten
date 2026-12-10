//! Git is invoked directly, never through a shell. All paths are literal pathspecs.
use crate::{paths, transfer};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Output, Stdio},
    sync::{Arc, Mutex},
};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: String,
    pub message: String,
}
impl AppError {
    pub fn new(code: &str, message: impl ToString) -> Self {
        Self {
            code: code.into(),
            message: message.to_string(),
        }
    }
}
pub type Result<T> = std::result::Result<T, AppError>;
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MergePreflight {
    pub head: String,
    pub target: String,
    pub clean: bool,
    pub files: Vec<String>,
    pub count: usize,
}
pub fn io_error(error: impl ToString) -> AppError {
    AppError::new("io", error)
}

#[derive(Default)]
pub struct GitService {
    pub executable: Mutex<String>,
    locks: Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>,
    pub askpass: Mutex<Option<(String, String)>>,
    /// The last operation that can be undone, per worktree root.
    pub(crate) undo: Mutex<HashMap<PathBuf, crate::history_tools::UndoEntry>>,
    /// Tests move discarded files here instead of the system Trash.
    pub(crate) trash_dir: Mutex<Option<PathBuf>>,
}

impl GitService {
    pub fn new(executable: String) -> Self {
        Self {
            executable: Mutex::new(executable),
            ..Default::default()
        }
    }
    pub fn run(&self, cwd: &Path, args: &[&str]) -> Result<Vec<u8>> {
        self.run_with_index(cwd, args, None)
    }

    pub(crate) fn run_with_index(
        &self,
        cwd: &Path,
        args: &[&str],
        index: Option<&Path>,
    ) -> Result<Vec<u8>> {
        self.run_with_input_and_index(cwd, args, index, None, true, &[])
    }
    pub(crate) fn run_with_input(
        &self,
        cwd: &Path,
        args: &[&str],
        input: &[u8],
    ) -> Result<Vec<u8>> {
        self.run_with_input_and_index(cwd, args, None, Some(input), true, &[])
    }
    /// Run with extra environment variables, such as a preserved author.
    pub(crate) fn run_with_env(
        &self,
        cwd: &Path,
        args: &[&str],
        input: Option<&[u8]>,
        env: &[(&str, &str)],
    ) -> Result<Vec<u8>> {
        self.run_with_input_and_index(cwd, args, None, input, true, env)
    }
    pub(crate) fn run_with_input_and_index(
        &self,
        cwd: &Path,
        args: &[&str],
        index: Option<&Path>,
        input: Option<&[u8]>,
        // Background work must never ask for credentials: without the bridge,
        // Git fails instead of prompting.
        prompt: bool,
        env: &[(&str, &str)],
    ) -> Result<Vec<u8>> {
        // Remote commands the user started report progress and can be cancelled.
        let transfer = transfer::current()
            .filter(|_| prompt && input.is_none())
            .zip(transfer::progress_position(args));
        let mut shown = args.to_vec();
        if let Some((_, position)) = &transfer {
            shown.insert(*position, "--progress");
        }
        let mut command = self.command(cwd, &shown, prompt)?;
        if input.is_some() {
            command.stdin(Stdio::piped());
        }
        if let Some(index) = index {
            command.env("GIT_INDEX_FILE", index);
        }
        command.envs(env.iter().copied());
        let execute = |command: &mut Command| -> std::io::Result<Output> {
            let mut child = command.spawn()?;
            std::thread::scope(|scope| {
                let writer = input.map(|input| {
                    let mut stdin = child.stdin.take().expect("piped stdin");
                    scope.spawn(move || std::io::Write::write_all(&mut stdin, input))
                });
                let output = child.wait_with_output();
                if let Some(writer) = writer {
                    writer
                        .join()
                        .map_err(|_| std::io::Error::other("Git input writer failed"))??;
                }
                output
            })
        };
        let result = match &transfer {
            Some((transfer, _)) => transfer.run(&mut command)?,
            None => execute(&mut command),
        };
        git_output(args, result)
    }
    /// Run a command that only reads, and stop it once it has written more than `limit`
    /// bytes. A longer result has one byte too many, which tells it was cut off.
    fn run_limited(&self, cwd: &Path, args: &[&str], limit: usize) -> Result<Vec<u8>> {
        let mut command = self.command(cwd, args, true)?;
        let mut cut = false;
        let mut execute = || -> std::io::Result<Output> {
            let mut child = command.spawn()?;
            let out = child.stdout.take().expect("piped stdout");
            let mut err = child.stderr.take().expect("piped stderr");
            std::thread::scope(|scope| {
                let errors = scope.spawn(move || {
                    let mut bytes = Vec::new();
                    err.read_to_end(&mut bytes).map(|_| bytes)
                });
                let mut stdout = Vec::new();
                let read = out.take(limit as u64 + 1).read_to_end(&mut stdout);
                cut = stdout.len() > limit;
                if cut || read.is_err() {
                    // It may have just finished by itself.
                    let _ = child.kill();
                }
                let status = child.wait()?;
                let stderr = errors
                    .join()
                    .map_err(|_| std::io::Error::other("Git error reader failed"))??;
                read?;
                Ok(Output {
                    status,
                    stdout,
                    stderr,
                })
            })
        };
        match execute() {
            Ok(output) if cut => Ok(output.stdout),
            result => git_output(args, result),
        }
    }
    /// Git with the app's environment, its input closed and its output piped.
    fn command(&self, cwd: &Path, args: &[&str], prompt: bool) -> Result<Command> {
        let executable = self.executable.lock().map_err(io_error)?.clone();
        let mut command = Command::new(executable);
        let arguments = args
            .iter()
            .map(|arg| paths::os(arg))
            .collect::<Option<Vec<_>>>()
            .ok_or_else(|| {
                AppError::new(
                    "unsupported_filename",
                    "This file's name is not valid Unicode, which Windows does not support. Its changes can be viewed on Linux or macOS.",
                )
            })?;
        command
            .current_dir(cwd)
            .arg("--no-pager")
            .args(arguments)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GCM_INTERACTIVE", "never")
            .env("LC_ALL", "C")
            .env("GIT_OPTIONAL_LOCKS", "0")
            // stdin is closed, so never wait on an editor (GIT_EDITOR beats core.editor).
            .env("GIT_EDITOR", "true")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let askpass = if prompt {
            self.askpass.lock().map_err(io_error)?.clone()
        } else {
            None
        };
        if let Some((endpoint, secret)) = askpass.as_ref() {
            let executable = std::env::current_exe().map_err(io_error)?;
            // Git treats ASKPASS as a command; quote only our own executable path.
            let path = executable.to_string_lossy().replace('\\', "/");
            command
                .env("GIT_ASKPASS", format!("\"{path}\" --gitkitten-askpass"))
                .env("SSH_ASKPASS", format!("\"{path}\" --gitkitten-askpass"))
                .env("GITKITTEN_ASKPASS_URL", endpoint)
                .env("GITKITTEN_ASKPASS_SECRET", secret);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        Ok(command)
    }
    pub fn text(&self, cwd: &Path, args: &[&str]) -> Result<String> {
        Ok(String::from_utf8_lossy(&self.run(cwd, args)?)
            .trim_end()
            .into())
    }
    pub fn root(&self, path: &str) -> Result<PathBuf> {
        // Otherwise starting Git there fails as if Git itself were missing.
        if !Path::new(path).is_dir() {
            return Err(AppError::new(
                "missing_folder",
                format!("{path} is not a folder, or no longer exists."),
            ));
        }
        let root = self.text(Path::new(path), &["rev-parse", "--show-toplevel"])?;
        std::fs::canonicalize(root).map_err(io_error)
    }
    pub fn lock_for(&self, root: &Path) -> Result<Arc<Mutex<()>>> {
        let common = self.text(
            root,
            &["rev-parse", "--path-format=absolute", "--git-common-dir"],
        )?;
        let key = std::fs::canonicalize(common).map_err(io_error)?;
        Ok(self
            .locks
            .lock()
            .map_err(io_error)?
            .entry(key)
            .or_default()
            .clone())
    }
    /// Counts commits the current branch is ahead of and behind its upstream,
    /// after an optional background fetch of every remote. The fetch never
    /// prompts for credentials and only updates remote-tracking refs, so the
    /// branch, index and working tree are untouched; a failed fetch (offline,
    /// credentials needed) still reports the last known counts.
    pub fn remote_status(&self, path: &str, fetch: bool) -> Result<RemoteStatus> {
        let root = self.root(path)?;
        let mut fetched = false;
        if fetch && !self.text(&root, &["remote"])?.trim().is_empty() {
            let lock = self.lock_for(&root)?;
            let _guard = lock.lock().map_err(io_error)?;
            fetched = self
                .run_with_input_and_index(
                    &root,
                    &["fetch", "--all", "--prune", "--quiet"],
                    None,
                    None,
                    false,
                    &[],
                )
                .is_ok();
        }
        let upstream = self
            .text(&root, &["rev-parse", "--abbrev-ref", "@{upstream}"])
            .ok();
        let (ahead, behind) = if upstream.is_some() {
            let counts = self
                .text(
                    &root,
                    &["rev-list", "--left-right", "--count", "HEAD...@{upstream}"],
                )
                .unwrap_or_default();
            let mut counts = counts
                .split_whitespace()
                .map(|s| s.parse::<u32>().unwrap_or(0));
            (counts.next().unwrap_or(0), counts.next().unwrap_or(0))
        } else {
            (0, 0)
        };
        // Whether there is any change is enough, so reading stops at the first one.
        let dirty = self
            .run_limited(
                &root,
                &["status", "--porcelain=v1", "-z", "--untracked-files=normal"],
                0,
            )
            .is_ok_and(|status| !status.is_empty());
        Ok(RemoteStatus {
            upstream,
            ahead,
            behind,
            dirty,
            fetched,
        })
    }
    pub fn snapshot(&self, path: &str) -> Result<Snapshot> {
        let root = self.root(path)?;
        // Starting Git is most of the cost, notably on Windows, so independent reads
        // run side by side in five fixed groups: at most five commands at once.
        let files = || -> Result<_> {
            let status = self.run(
                &root,
                &["status", "--porcelain=v1", "-z", "--untracked-files=all"],
            )?;
            let mut files = parse_status(&status);
            self.add_working_line_stats(&root, &mut files);
            let large = self.large_files(&root, &files);
            Ok((files, large))
        };
        let refs = || -> Result<_> {
            let branch = self
                .text(&root, &["symbolic-ref", "--quiet", "--short", "HEAD"])
                .unwrap_or_else(|_| "Detached HEAD".into());
            let refs_text = self.text(
                &root,
                &[
                    "for-each-ref",
                    // An annotated tag is its own object: the starred fields peel it
                    // to the tagged commit, whose ID and date the graph needs. Its
                    // own date field is empty, so the tagged commit's date follows.
                    "--format=%(refname)%00%(objectname)%00%(HEAD)%00%(committerdate:iso-strict)%00%(*committerdate:iso-strict)%00%(*objectname)",
                    "refs/heads",
                    "refs/remotes",
                    "refs/tags",
                ],
            )?;
            let reflog = self
                .text(
                    &root,
                    &["reflog", "show", "--format=%gs", "-n", "500", "HEAD"],
                )
                .unwrap_or_default();
            Ok((branch, refs_text, reflog))
        };
        let state = || -> Result<_> {
            let stash_text = self.text(&root, &["stash", "list", "--format=%gd%x00%gs"])?;
            let git_dir = PathBuf::from(self.text(&root, &["rev-parse", "--absolute-git-dir"])?);
            let operation = operation_state(&git_dir);
            let bisect = self.bisect_state(&root, &git_dir);
            Ok((stash_text, operation, bisect))
        };
        let tracking = || {
            let upstream = self
                .text(&root, &["rev-parse", "--abbrev-ref", "@{upstream}"])
                .ok();
            let counts = self
                .text(
                    &root,
                    &["rev-list", "--left-right", "--count", "HEAD...@{upstream}"],
                )
                .unwrap_or_default();
            // Each remote's fetch URL, for managing remotes.
            let remote_urls: std::collections::BTreeMap<String, String> = self
                .text(&root, &["remote", "-v"])
                .unwrap_or_default()
                .lines()
                .filter_map(|line| {
                    let (name, rest) = line.split_once('\t')?;
                    let url = rest.strip_suffix(" (fetch)")?;
                    Some((name.to_owned(), url.to_owned()))
                })
                .collect();
            (upstream, counts, remote_urls)
        };
        let remote = || -> Result<_> {
            let remotes: Vec<String> = self
                .text(&root, &["remote"])?
                .lines()
                .map(str::to_owned)
                .collect();
            // The branch a remote's HEAD names (set when cloning), preferring origin.
            let default_branch = remotes
                .iter()
                .filter(|remote| *remote == "origin")
                .chain(remotes.iter().filter(|remote| *remote != "origin"))
                .find_map(|remote| {
                    let head = format!("refs/remotes/{remote}/HEAD");
                    let target = self
                        .text(&root, &["symbolic-ref", "--quiet", "--short", &head])
                        .ok()?;
                    target
                        .strip_prefix(&format!("{remote}/"))
                        .map(str::to_owned)
                });
            // Commits on local branches or a detached HEAD that no remote branch has.
            // Without a remote there is nowhere to push, so nothing is flagged.
            let unpushed = if remotes.is_empty() {
                Vec::new()
            } else {
                self.text(
                    &root,
                    &[
                        "rev-list",
                        "--max-count=500",
                        "--branches",
                        "HEAD",
                        "--not",
                        "--remotes",
                    ],
                )
                .map(|text| text.lines().map(str::to_owned).collect())
                .unwrap_or_default()
            };
            Ok((remotes, default_branch, unpushed))
        };
        let (files, refs, state, tracking, remote) = std::thread::scope(|scope| {
            let refs = scope.spawn(refs);
            let state = scope.spawn(state);
            let tracking = scope.spawn(tracking);
            let remote = scope.spawn(remote);
            (
                files(),
                joined(refs),
                joined(state),
                joined(tracking),
                joined(remote),
            )
        });
        let (files, large_files) = files?;
        let (branch, refs_text, reflog) = refs?;
        let (stash_text, operation, bisect) = state?;
        let (upstream, counts, remote_urls) = tracking;
        let (remotes, default_branch, unpushed) = remote?;
        let references: Vec<Reference> = refs_text
            .lines()
            .filter_map(|line| {
                let fields: Vec<_> = line.split('\0').collect();
                (fields.len() == 6).then(|| Reference {
                    name: fields[0].into(),
                    oid: if fields[5].is_empty() {
                        fields[1]
                    } else {
                        fields[5]
                    }
                    .into(),
                    current: fields[2] == "*",
                    date: [fields[3], fields[4]]
                        .into_iter()
                        .find(|date| !date.is_empty())
                        .map(str::to_owned),
                })
            })
            .collect();
        // Branches checked out most recently, newest first, as GitHub Desktop
        // lists them: read from HEAD's reflog and kept only while they exist.
        let mut recent_branches: Vec<String> = vec![];
        for line in reflog.lines() {
            let Some((_, to)) = line
                .strip_prefix("checkout: moving from ")
                .and_then(|moves| moves.rsplit_once(" to "))
            else {
                continue;
            };
            let exists = references
                .iter()
                .any(|reference| reference.name == format!("refs/heads/{to}"));
            if exists && !recent_branches.iter().any(|name| name == to) {
                recent_branches.push(to.to_owned());
                if recent_branches.len() == 5 {
                    break;
                }
            }
        }
        let stashes = stash_text
            .lines()
            .filter_map(|line| {
                line.split_once('\0').map(|(name, message)| Stash {
                    name: name.into(),
                    message: message.into(),
                })
            })
            .collect();
        let undo = self.undo_info(&root, &branch, &references);
        let mut counts = counts
            .split_whitespace()
            .map(|s| s.parse::<u32>().unwrap_or(0));
        let ahead = counts.next().unwrap_or(0);
        let behind = counts.next().unwrap_or(0);
        Ok(Snapshot {
            root: root.to_string_lossy().into(),
            branch,
            files,
            large_files,
            references,
            stashes,
            operation: operation.map(str::to_owned),
            upstream,
            ahead,
            behind,
            remotes,
            unpushed,
            default_branch,
            recent_branches,
            remote_urls,
            bisect,
            undo,
        })
    }
    /// Fills in lines added and removed relative to HEAD. New files (untracked, or any
    /// file before the first commit) are counted directly within a size limit.
    fn add_working_line_stats(&self, root: &Path, files: &mut [FileChange]) {
        let has_head = self
            .run(root, &["rev-parse", "--verify", "HEAD^{commit}"])
            .is_ok();
        if has_head {
            if let Ok(numstat) = self.run(root, &["diff", "HEAD", "--numstat", "-z", "-M", "--"]) {
                apply_line_stats(files, &parse_numstat(&numstat));
            }
        }
        let mut counted = 0;
        for file in files.iter_mut() {
            let new_file = file.index == "?" || (!has_head && file.worktree != "D");
            if !new_file || file.additions.is_some() || counted >= NEW_FILE_COUNT_LIMIT {
                continue;
            }
            counted += 1;
            if let Some(lines) = count_lines(&paths::join(root, &file.path)) {
                file.additions = Some(lines);
                file.deletions = Some(0);
            }
        }
    }
    /// Preview a merge of committed tips. merge-tree writes only unreachable Git
    /// objects, never refs, the real index, working files or operation state.
    pub fn merge_preflight(&self, path: &str, target: &str) -> Result<MergePreflight> {
        let root = self.root(path)?;
        let lock = self.lock_for(&root)?;
        let _guard = lock.lock().map_err(io_error)?;
        let snapshot = self.snapshot(path)?;
        if snapshot.operation.is_some() {
            return Err(AppError::new(
                "operation_in_progress",
                "Finish the current Git operation before checking a possible merge.",
            ));
        }
        let reference = snapshot
            .references
            .iter()
            .find(|reference| {
                reference.name == target
                    && (target.starts_with("refs/heads/") || target.starts_with("refs/remotes/"))
                    && !target.ends_with("/HEAD")
            })
            .ok_or_else(|| {
                AppError::new("invalid_ref", "Choose a listed local or remote branch.")
            })?;
        let head = self.text(&root, &["rev-parse", "--verify", "HEAD^{commit}"])?;
        validate_oid(&head)?;
        validate_oid(&reference.oid)?;
        let input = format!("{head} {}\n", reference.oid);
        let output = self.run_with_input(&root, &["merge-tree", "--write-tree", "--stdin", "--name-only", "--no-messages"], input.as_bytes())
            .map_err(|error| AppError::new("merge_check_unavailable", format!("Could not preview the merge. This feature needs Git with merge-tree --write-tree support (2.38 or newer). {}", error.message)))?;
        let fields = output.split(|byte| *byte == 0).collect::<Vec<_>>();
        let clean = match fields.first().copied() {
            Some(b"1") => true,
            Some(b"0") => false,
            _ => {
                return Err(AppError::new(
                    "merge_check_unavailable",
                    "Git returned an unsupported merge preview.",
                ))
            }
        };
        let tree = fields
            .get(1)
            .ok_or_else(|| AppError::new("merge_check_unavailable", "Missing merge result."))?;
        validate_oid(&String::from_utf8_lossy(tree))?;
        let paths = fields
            .iter()
            .skip(2)
            .take_while(|path| !path.is_empty())
            .map(|path| paths::from_bytes(path))
            .collect::<Vec<_>>();
        let count = paths.len();
        Ok(MergePreflight {
            head,
            target: reference.oid.clone(),
            clean,
            files: paths.into_iter().take(200).collect(),
            count,
        })
    }
    #[cfg(test)]
    pub fn history(
        &self,
        path: &str,
        limit: usize,
        reference: Option<&str>,
        file: Option<&str>,
    ) -> Result<Vec<Commit>> {
        self.history_hiding(path, limit, reference, file, &[])
    }
    /// History as `history` reads it, but with all references the graph leaves out
    /// `hidden` branches, remote branches and tags: full names such as
    /// `refs/remotes/origin/old`, or `refs/remotes/origin/*` for all of a remote's.
    /// HEAD is always shown.
    pub fn history_hiding(
        &self,
        path: &str,
        limit: usize,
        reference: Option<&str>,
        file: Option<&str>,
        hidden: &[String],
    ) -> Result<Vec<Commit>> {
        let exclusions = hidden_exclusions(hidden)?;
        let root = self.root(path)?;
        // File history follows one path on the selected branch, across renames.
        let file = file.filter(|file| !file.is_empty());
        if let Some(file) = file {
            validate_file_path(file)?;
        }
        let pathspec = file.map(|file| format!(":(literal){file}"));
        let has_head = self
            .run(&root, &["rev-parse", "--verify", "HEAD^{commit}"])
            .is_ok();
        let count = format!("--max-count={}", limit.clamp(1, 50000));
        let mut args = vec![
            "log",
            "--topo-order",
            "-z",
            "--format=%H%x00%P%x00%an%x00%ae%x00%aI%x00%s",
            &count,
        ];
        if file.is_some() {
            args.push("--follow");
            if let Some(reference) = reference.filter(|s| !s.is_empty()) {
                validate_ref(reference)?;
                args.push(reference);
            } else if has_head {
                args.push("HEAD");
            } else {
                return Ok(vec![]);
            }
            args.push("--");
            args.extend(pathspec.as_deref());
            return Ok(parse_history(&self.run(&root, &args)?));
        }
        if let Some(reference) = reference.filter(|s| !s.is_empty()) {
            validate_ref(reference)?;
            args.push(reference);
        } else {
            // Tool checkpoints (for example refs/codex/*) are not user history.
            // They may exist before the repository's first actual commit.
            let visible_refs = self.text(
                &root,
                &[
                    "for-each-ref",
                    "--format=%(refname)",
                    "refs/heads",
                    "refs/remotes",
                    "refs/tags",
                ],
            )?;
            if !has_head && visible_refs.is_empty() {
                return Ok(vec![]);
            }
            // Each --exclude applies only to the option after it.
            for (prefix, option) in [
                ("refs/heads/", "--branches"),
                ("refs/remotes/", "--remotes"),
                ("refs/tags/", "--tags"),
            ] {
                args.extend(
                    exclusions
                        .iter()
                        .filter(|(kind, _)| *kind == prefix)
                        .map(|(_, exclude)| exclude.as_str()),
                );
                args.push(option);
            }
            // Include detached HEAD commits, but never pass an unborn HEAD to log.
            if has_head {
                args.push("HEAD");
            }
        }
        args.push("--");
        args.extend(pathspec.as_deref());
        let bytes = self.run(&root, &args)?;
        Ok(parse_history(&bytes))
    }
    /// Commits anywhere in the repository whose message, author or ID matches
    /// `query` (case-insensitive, literal), newest first. Searches all of
    /// history, not only what the graph has loaded.
    /// Commits whose message or author contains `query`, or with that ID; with
    /// `content`, instead commits that added or removed the text (`git log -S`).
    #[cfg(test)]
    pub fn search_history(&self, path: &str, query: &str, content: bool) -> Result<Vec<Commit>> {
        self.search_history_filtered(path, query, content, &HistoryFilter::default())
    }
    /// Commits matching `query`, limited to an author and dates when `filter` says so.
    /// With a filter, an empty query finds every commit that passes it.
    pub fn search_history_filtered(
        &self,
        path: &str,
        query: &str,
        content: bool,
        filter: &HistoryFilter,
    ) -> Result<Vec<Commit>> {
        let root = self.root(path)?;
        let query = query.trim();
        let limits = filter.arguments()?;
        if query.len() > 200 || query.chars().any(char::is_control) {
            return Ok(vec![]);
        }
        if query.is_empty() && (limits.is_empty() || content) {
            return Ok(vec![]);
        }
        let format = "--format=%H%x00%P%x00%an%x00%ae%x00%aI%x00%s";
        let search = |pattern: Option<String>| -> Result<Vec<Commit>> {
            let mut args = vec![
                "log",
                "-z",
                format,
                "--max-count=200",
                "--regexp-ignore-case",
                "--fixed-strings",
            ];
            args.extend(limits.iter().map(String::as_str));
            if let Some(pattern) = pattern.as_deref() {
                args.push(pattern);
            }
            args.extend(["--branches", "--remotes", "--tags", "--"]);
            Ok(parse_history(&self.run(&root, &args)?))
        };
        if query.is_empty() {
            return search(None);
        }
        if content {
            // -S matches the literal text; --fixed-strings above has no effect on it.
            let mut found = search(Some(format!("-S{query}")))?;
            found.sort_by(|a, b| b.date.cmp(&a.date));
            return Ok(found);
        }
        let mut found = search(Some(format!("--grep={query}")))?;
        // Two --author options would match either, so the chosen author wins.
        if filter.author.is_none() {
            found.extend(search(Some(format!("--author={query}")))?);
        }
        // An abbreviated or full commit ID.
        if query.len() >= 4 && query.bytes().all(|b| b.is_ascii_hexdigit()) {
            let target = format!("{query}^{{commit}}");
            if let Ok(oid) = self.text(&root, &["rev-parse", "--verify", "--quiet", &target]) {
                found.extend(parse_history(&self.run(
                    &root,
                    &["log", "-z", format, "--max-count=1", oid.trim(), "--"],
                )?));
            }
        }
        let mut seen = std::collections::HashSet::new();
        found.retain(|commit| seen.insert(commit.oid.clone()));
        found.sort_by(|a, b| b.date.cmp(&a.date));
        found.truncate(200);
        Ok(found)
    }

    /// Local tags on the current branch's history that its remote lacks, so a
    /// push can send them like GitHub Desktop sends tags it created. Asks the
    /// remote (`ls-remote`) without ever prompting for credentials.
    pub fn unpushed_tags(&self, path: &str) -> Result<Vec<String>> {
        let root = self.root(path)?;
        let snapshot = self.snapshot(path)?;
        let Some(remote) = Self::upstream_parts(&snapshot)
            .map(|(remote, _)| remote)
            .or_else(|| snapshot.remotes.iter().find(|r| *r == "origin").cloned())
        else {
            return Ok(vec![]);
        };
        let local = self.text(
            &root,
            &[
                "for-each-ref",
                "--merged=HEAD",
                "--format=%(refname:strip=2)",
                "refs/tags",
            ],
        )?;
        if local.trim().is_empty() {
            return Ok(vec![]);
        }
        let listed = self.run_with_input_and_index(
            &root,
            &["ls-remote", "--tags", "--refs", &remote],
            None,
            None,
            false,
            &[],
        )?;
        let remote_tags: std::collections::HashSet<&str> = std::str::from_utf8(&listed)
            .unwrap_or_default()
            .lines()
            .filter_map(|line| line.split('\t').nth(1)?.strip_prefix("refs/tags/"))
            .collect();
        Ok(local
            .lines()
            .filter(|tag| !tag.is_empty() && !remote_tags.contains(tag))
            .map(str::to_owned)
            .collect())
    }

    /// Compare `head` with `base` like a pull request would: the commits each
    /// has that the other lacks, and the files `head` changed since they forked.
    /// Compare `head` with `base`: like a pull request, from their merge base, or
    /// `direct`ly from `base`, as for two commits or a tag. Without `head`, the
    /// working files are compared with `base`, and the commits are HEAD's.
    pub fn compare(
        &self,
        path: &str,
        base: &str,
        head: Option<&str>,
        direct: bool,
    ) -> Result<Comparison> {
        let root = self.root(path)?;
        validate_ref(base)?;
        if let Some(head) = head {
            validate_ref(head)?;
        }
        let resolve = |name: &str| {
            self.text(
                &root,
                &["rev-parse", "--verify", &format!("{name}^{{commit}}")],
            )
            .map_err(|_| AppError::new("invalid_ref", format!("{name} is not a branch or commit.")))
        };
        let base_oid = resolve(base)?;
        let head_oid = resolve(head.unwrap_or("HEAD"))?;
        let working = head.is_none();
        let commits = |range: &str| -> Result<Vec<Commit>> {
            Ok(parse_history(&self.run(
                &root,
                &[
                    "log",
                    "--topo-order",
                    "-z",
                    "--format=%H%x00%P%x00%an%x00%ae%x00%aI%x00%s",
                    "--max-count=500",
                    range,
                    "--",
                ],
            )?))
        };
        let ahead = commits(&format!("{base_oid}..{head_oid}"))?;
        let behind = commits(&format!("{head_oid}..{base_oid}"))?;
        // Unrelated histories have no merge base; nothing to diff then.
        let merge_base = self
            .text(&root, &["merge-base", &base_oid, &head_oid])
            .ok()
            .filter(|oid| !oid.is_empty());
        let from = if direct || working {
            Some(base_oid.clone())
        } else {
            merge_base.clone()
        };
        // The working files are the other side when there is no head.
        let ends = |from: &str, first: &[&'static str]| -> Vec<String> {
            let mut args: Vec<String> = first.iter().map(|arg| (*arg).to_owned()).collect();
            args.push(from.to_owned());
            if !working {
                args.push(head_oid.clone());
            }
            args.push("--".into());
            args
        };
        let mut files = Vec::new();
        if let Some(from) = &from {
            let args = ends(from, &["diff", "--name-status", "--no-renames", "-z"]);
            let args: Vec<&str> = args.iter().map(String::as_str).collect();
            let names = self.run(&root, &args)?;
            let fields: Vec<_> = names.split(|byte| *byte == 0).collect();
            for pair in fields
                .chunks(2)
                .filter(|pair| pair.len() == 2 && !pair[1].is_empty())
            {
                files.push(FileChange {
                    path: paths::from_bytes(pair[1]),
                    original_path: None,
                    index: String::from_utf8_lossy(pair[0]).into(),
                    worktree: " ".into(),
                    additions: None,
                    deletions: None,
                });
            }
            let args = ends(from, &["diff", "--numstat", "--no-renames", "-z"]);
            let args: Vec<&str> = args.iter().map(String::as_str).collect();
            if let Ok(stats) = self.run(&root, &args) {
                apply_line_stats(&mut files, &parse_numstat(&stats));
            }
        }
        Ok(Comparison {
            base: base_oid,
            head: head_oid,
            merge_base,
            from,
            working,
            ahead,
            behind,
            files,
        })
    }
    /// Linked worktrees, submodules and whether Git LFS is installed and used.
    pub fn linked(&self, path: &str) -> Result<Linked> {
        let root = self.root(path)?;
        let listed = self.text(&root, &["worktree", "list", "--porcelain"])?;
        let mut worktrees = parse_worktrees(&listed);
        let here = std::fs::canonicalize(&root).ok();
        for worktree in &mut worktrees {
            worktree.current = std::fs::canonicalize(&worktree.path).ok() == here && here.is_some();
        }
        let submodules = if root.join(".gitmodules").exists() {
            parse_submodules(&self.text(&root, &["submodule", "status", "--recursive"])?)
        } else {
            vec![]
        };
        let lfs = Lfs {
            installed: self.run(&root, &["lfs", "version"]).is_ok(),
            used: std::fs::read_to_string(root.join(".gitattributes"))
                .is_ok_and(|text| text.contains("filter=lfs")),
            tracking: self.text(&root, &["lfs", "track"]).unwrap_or_default(),
        };
        Ok(Linked {
            worktrees,
            submodules,
            lfs,
        })
    }
    /// Add a working folder for a branch, creating the branch (from `start`,
    /// or HEAD) when it does not exist yet. The folder must be new or empty.
    fn worktree_add(
        &self,
        root: &Path,
        folder: &str,
        branch: &str,
        start: Option<&str>,
    ) -> Result<String> {
        let target = Path::new(folder);
        if !target.is_absolute() {
            return Err(AppError::new(
                "invalid_path",
                "Choose a folder for the worktree.",
            ));
        }
        if target.exists()
            && std::fs::read_dir(target)
                .map_err(io_error)?
                .next()
                .is_some()
        {
            return Err(AppError::new(
                "invalid_path",
                "Choose an empty folder for the worktree.",
            ));
        }
        self.check_branch(root, branch)?;
        let exists = self
            .run(
                root,
                &["rev-parse", "--verify", &format!("refs/heads/{branch}")],
            )
            .is_ok();
        let mut args = vec!["worktree", "add"];
        if exists {
            args.extend(["--", folder, branch]);
        } else {
            args.extend(["-b", branch, "--", folder]);
            args.extend(start);
        }
        self.text(root, &args)
    }
    /// Remove a linked worktree's folder. Git refuses when it has changes, so
    /// nothing uncommitted is lost; the main and open worktrees stay.
    fn worktree_remove(&self, root: &Path, folder: &str) -> Result<String> {
        let listed = self.text(root, &["worktree", "list", "--porcelain"])?;
        let worktrees = parse_worktrees(&listed);
        let here = std::fs::canonicalize(root).ok();
        let worktree = worktrees
            .iter()
            .find(|worktree| worktree.path == folder)
            .ok_or_else(|| AppError::new("invalid_request", "That worktree no longer exists."))?;
        if worktree.main || std::fs::canonicalize(&worktree.path).ok() == here {
            return Err(AppError::new(
                "invalid_request",
                "The main worktree and the one open here cannot be removed.",
            ));
        }
        if worktree.prunable {
            return self.text(root, &["worktree", "prune"]);
        }
        self.text(root, &["worktree", "remove", "--", folder])
    }
    /// Squash a branch's changes into one new commit on the current branch,
    /// using the message Git prepares. Needs a clean tree, so the commit holds
    /// only the branch's changes; conflicts are left to resolve and commit.
    fn merge_squash(&self, root: &Path, snapshot: &Snapshot, value: &str) -> Result<String> {
        validate_ref(value)?;
        if !snapshot.files.is_empty() {
            return Err(AppError::new(
                "invalid_request",
                "Commit or stash your changes before squashing a branch.",
            ));
        }
        self.run(root, &["merge", "--squash", "--end-of-options", value])
            .map_err(|error| {
                AppError::new(
                    &error.code,
                    format!(
                        "{} Resolve the conflicted files, then commit them to finish the squash.",
                        error.message
                    ),
                )
            })?;
        let staged = self.run(root, &["diff", "--cached", "--quiet"]).is_err();
        if !staged {
            return Err(AppError::new(
                "invalid_request",
                "This branch has nothing to squash into the current one.",
            ));
        }
        self.text(root, &["-c", "core.editor=true", "commit", "--no-edit"])
    }
    /// Commits on `reference` that HEAD does not have: what merging it brings in.
    pub fn merge_count(&self, path: &str, reference: &str) -> Result<u64> {
        validate_ref(reference)?;
        let root = self.root(path)?;
        let range = format!("HEAD..{reference}");
        let count = self.text(&root, &["rev-list", "--count", "--end-of-options", &range])?;
        count
            .trim()
            .parse()
            .map_err(|_| AppError::new("git_error", "Could not count the commits to merge."))
    }
    /// Who last changed each line of a file, in the working tree or as of commit
    /// `oid`. Uncommitted lines use the all-zero commit ID. Large files are refused,
    /// like previews.
    pub fn blame(&self, path: &str, file: &str, oid: Option<&str>) -> Result<Blame> {
        validate_file_path(file)?;
        let root = self.root(path)?;
        let size = if let Some(oid) = oid {
            validate_oid(oid)?;
            self.text(&root, &["cat-file", "-s", &format!("{oid}:{file}")])?
                .parse()
                .map_err(io_error)?
        } else {
            std::fs::metadata(paths::join(&root, file))
                .map_err(io_error)?
                .len()
        };
        if size > 2 * 1024 * 1024 {
            return Err(AppError::new(
                "too_large",
                "This file is too large to blame here. Use git blame in a terminal.",
            ));
        }
        let read = |ignore: Option<&str>| {
            let mut args = vec!["blame", "--porcelain"];
            args.extend(ignore);
            args.extend(oid);
            args.extend(["--", file]);
            let bytes = self.run(&root, &args)?;
            Ok::<_, AppError>(parse_blame(&String::from_utf8_lossy(&bytes)))
        };
        // The file GitHub reads too. A link could lead out of the repository.
        let listed = std::fs::symlink_metadata(root.join(IGNORE_REVS))
            .is_ok_and(|entry| entry.is_file())
            .then(|| read(Some(&format!("--ignore-revs-file={IGNORE_REVS}"))));
        if let Some(Ok(mut blame)) = listed {
            blame.ignoring = true;
            return Ok(blame);
        }
        // Git refuses a list it cannot read. The lines' last commits are still worth showing.
        read(None)
    }
    /// Whether a commit is signed and what the local signing tools make of it. Unsigned
    /// commits are found from the commit object alone, without starting GPG or SSH.
    pub fn signature(&self, path: &str, oid: &str) -> Result<Option<Signature>> {
        validate_oid(oid)?;
        let root = self.root(path)?;
        let object = self.run(&root, &["cat-file", "commit", oid])?;
        if !signed_object(&object) {
            return Ok(None);
        }
        // Checking can fail when GPG or SSH is missing; it is still signed then.
        let checked = self
            .text(
                &root,
                &[
                    "log",
                    "-1",
                    "--no-walk",
                    "--format=%G?%x00%GS%x00%GK",
                    oid,
                    "--",
                ],
            )
            .unwrap_or_default();
        Ok(Some(signature_from(&checked)))
    }
    pub fn details(&self, path: &str, oid: &str) -> Result<CommitDetails> {
        validate_oid(oid)?;
        let root = self.root(path)?;
        let message = self.text(&root, &["show", "-s", "--format=%B", oid, "--"])?;
        // Diff against first parent; --root also makes the initial commit inspectable.
        let names = self.run(
            &root,
            &[
                "diff-tree",
                "--root",
                "--no-commit-id",
                "--name-status",
                "--no-renames",
                "-r",
                "--first-parent",
                "-m",
                "-z",
                oid,
                "--",
            ],
        )?;
        let fields: Vec<_> = names.split(|b| *b == 0).collect();
        let files = fields
            .chunks(2)
            .filter(|f| f.len() == 2 && !f[1].is_empty())
            .map(|f| FileChange {
                path: paths::from_bytes(f[1]),
                original_path: None,
                index: String::from_utf8_lossy(f[0]).into(),
                worktree: " ".into(),
                additions: None,
                deletions: None,
            })
            .collect::<Vec<_>>();
        let mut files = files;
        // Line counts are informative only, so a failure leaves them out.
        if let Ok(numstat) = self.run(
            &root,
            &[
                "diff-tree",
                "--root",
                "--no-commit-id",
                "--numstat",
                "--no-renames",
                "-r",
                "--first-parent",
                "-m",
                "-z",
                oid,
                "--",
            ],
        ) {
            apply_line_stats(&mut files, &parse_numstat(&numstat));
        }
        Ok(CommitDetails { message, files })
    }
    pub fn stash_details(&self, path: &str, name: &str) -> Result<StashDetails> {
        let root = self.root(path)?;
        let lock = self.lock_for(&root)?;
        let _guard = lock.lock().map_err(io_error)?;
        if !self
            .snapshot(path)?
            .stashes
            .iter()
            .any(|stash| stash.name == name)
        {
            return Err(AppError::new("invalid_request", "Stash no longer exists."));
        }
        let oid = self.text(&root, &["rev-parse", "--verify", name])?;
        let message = self.text(&root, &["show", "-s", "--format=%B", &oid, "--"])?;
        let base = format!("{oid}^1");
        let names = self.run(
            &root,
            &[
                "diff",
                "--name-status",
                "--no-renames",
                "-z",
                &base,
                &oid,
                "--",
            ],
        )?;
        let fields: Vec<_> = names.split(|byte| *byte == 0).collect();
        let mut files = Vec::new();
        for pair in fields
            .chunks(2)
            .filter(|pair| pair.len() == 2 && !pair[1].is_empty())
        {
            files.push(FileChange {
                path: paths::from_bytes(pair[1]),
                original_path: None,
                index: String::from_utf8_lossy(pair[0]).into(),
                worktree: " ".into(),
                additions: None,
                deletions: None,
            });
        }
        let stats = self.run(
            &root,
            &["diff", "--numstat", "--no-renames", "-z", &base, &oid, "--"],
        )?;
        apply_line_stats(&mut files, &parse_numstat(&stats));
        // Git stores included untracked files in the stash's third parent.
        if let Ok(untracked) = self.text(&root, &["rev-parse", "--verify", &format!("{oid}^3")]) {
            files.extend(self.details(path, &untracked)?.files);
        }
        files.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(StashDetails {
            oid,
            message,
            files,
        })
    }

    pub fn diff(&self, path: &str, file: &str, source: &str, oid: Option<&str>) -> Result<Diff> {
        self.diff_options(path, file, source, oid, 3, false)
    }
    pub fn diff_options(
        &self,
        path: &str,
        file: &str,
        source: &str,
        oid: Option<&str>,
        context: u32,
        ignore_whitespace: bool,
    ) -> Result<Diff> {
        let root = self.root(path)?;
        validate_file_path(file)?;
        let context_arg = format!("--unified={}", context.min(100_000));
        let run_diff = |args: &[&str]| {
            let mut args = args.to_vec();
            let position = args
                .iter()
                .position(|arg| *arg == "--")
                .unwrap_or(args.len());
            args.insert(position, &context_arg);
            if ignore_whitespace {
                args.insert(position, "--ignore-all-space");
            }
            self.run_limited(&root, &args, PREVIEW_LIMIT)
        };
        if source == "stash" {
            let oid = oid.ok_or_else(|| AppError::new("invalid_request", "Choose a stash."))?;
            validate_oid(oid)?;
            let object = format!("{oid}^3:{file}");
            let preview_oid = if self.run(&root, &["cat-file", "-e", &object]).is_ok() {
                self.text(&root, &["rev-parse", "--verify", &format!("{oid}^3")])?
            } else {
                oid.to_owned()
            };
            if preview_oid != oid || crate::image_preview::mime_type(file).is_some() {
                return self.diff_options(
                    path,
                    file,
                    "commit",
                    Some(&preview_oid),
                    context,
                    ignore_whitespace,
                );
            }
            let literal = format!(":(literal){file}");
            let bytes = run_diff(&[
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--no-renames",
                &format!("{oid}^1"),
                oid,
                "--",
                &literal,
            ])?;
            return Ok(diff_preview(&bytes));
        }
        if source == "compare" {
            // "<from>..<head>": the change from the merge base, or another commit, to
            // the compared tip. "<from>.." compares the working file with `from`.
            let range = oid.unwrap_or_default();
            let (base, head) = range
                .split_once("..")
                .ok_or_else(|| AppError::new("invalid_request", "Choose what to compare."))?;
            validate_oid(base)?;
            if !head.is_empty() {
                validate_oid(head)?;
            }
            let literal = format!(":(literal){file}");
            let mut args = vec![
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--no-renames",
                base,
            ];
            if !head.is_empty() {
                args.push(head);
            }
            args.extend(["--", &literal]);
            let bytes = run_diff(&args)?;
            return Ok(diff_preview(&bytes));
        }
        if let Some(mime) = crate::image_preview::mime_type(file) {
            return crate::image_preview::load(self, &root, file, source, oid, mime);
        }
        let literal_file = format!(":(literal){file}");
        let bytes = match source {
            "untracked" => {
                let target = std::fs::canonicalize(paths::join(&root, file)).map_err(io_error)?;
                if !target.starts_with(&root) {
                    return Err(AppError::new(
                        "invalid_path",
                        "File is outside the repository",
                    ));
                }
                let metadata = std::fs::metadata(&target).map_err(io_error)?;
                if metadata.len() > PREVIEW_LIMIT as u64 {
                    return Ok(Diff {
                        text: "File exceeds the 2 MB preview limit.".into(),
                        binary: false,
                        truncated: true,
                        image: None,
                    });
                }
                std::fs::read(target).map_err(io_error)?
            }
            "commit" => {
                let oid =
                    oid.ok_or_else(|| AppError::new("invalid_request", "Commit is required"))?;
                validate_oid(oid)?;
                run_diff(&[
                    "show",
                    "--format=",
                    "--first-parent",
                    "--no-ext-diff",
                    "--no-textconv",
                    "--no-renames",
                    oid,
                    "--",
                    &literal_file,
                ])?
            }
            "working" => {
                if self
                    .run(&root, &["rev-parse", "--verify", "HEAD^{commit}"])
                    .is_ok()
                {
                    run_diff(&[
                        "diff",
                        "--no-ext-diff",
                        "--no-textconv",
                        "--no-renames",
                        "HEAD",
                        "--",
                        &literal_file,
                    ])?
                } else {
                    run_diff(&[
                        "diff",
                        "--no-index",
                        "--no-ext-diff",
                        "--no-textconv",
                        "--",
                        "/dev/null",
                        file,
                    ])?
                }
            }
            "staged" => run_diff(&[
                "diff",
                "--cached",
                "--no-ext-diff",
                "--no-textconv",
                "--no-renames",
                "--",
                &literal_file,
            ])?,
            "unstaged" => run_diff(&[
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--no-renames",
                "--",
                &literal_file,
            ])?,
            _ => return Err(AppError::new("invalid_request", "Unknown diff source")),
        };
        Ok(diff_preview(&bytes))
    }
    pub fn mutate(&self, path: &str, request: Mutation) -> Result<String> {
        let root = self.root(path)?;
        let lock = self.lock_for(&root)?;
        let _guard = lock.lock().map_err(io_error)?;
        if request.action == "undo" {
            let snapshot = self.snapshot(path)?;
            return self.undo(&root, &snapshot, request.value.as_deref().unwrap_or(""));
        }
        // Remember where refs were, so the operation can be undone afterwards.
        let before = self.undo_before(&root, &request);
        let action = request.action.clone();
        let value = request.value.clone();
        let result = self.mutate_locked(path, request);
        if result.is_ok() {
            self.undo_record(&root, &action, value.as_deref(), before);
        }
        result
    }
    /// Runs one mutation; the caller holds the repository's lock.
    fn mutate_locked(&self, path: &str, request: Mutation) -> Result<String> {
        let root = self.root(path)?;
        let snapshot = self.snapshot(path)?;
        if snapshot.operation.is_some()
            && !matches!(
                request.action.as_str(),
                "stage"
                    | "unstage"
                    | "merge_continue"
                    | "merge_abort"
                    | "mergetool"
                    | "operation_continue"
                    | "operation_abort"
                    | "operation_skip"
                    | "conflict_resolve"
                    | "conflict_take"
            )
        {
            return Err(AppError::new(
                "operation_in_progress",
                "Finish or abort the current Git operation first.",
            ));
        }
        let value = request.value.as_deref().unwrap_or("");
        // An optional start point for new branches and tags; only full commit IDs.
        let start = request.base.as_deref();
        if let Some(start) = start {
            validate_oid(start)?;
        }
        if matches!(
            request.action.as_str(),
            "conflict_resolve" | "conflict_take"
        ) {
            return crate::conflicts::resolve(self, &root, &snapshot, &request);
        }
        if request.action == "worktree_add" {
            return self.worktree_add(&root, value, request.target.as_deref().unwrap_or(""), start);
        }
        if request.action == "worktree_remove" {
            return self.worktree_remove(&root, value);
        }
        if request.action == "rebase_interactive" {
            return self.rebase_interactive(
                &root,
                &snapshot,
                start.unwrap_or(""),
                &request.plan,
                request.force,
            );
        }
        if request.action == "push_force_lease" {
            return self.push_force_lease(&root, &snapshot, start.unwrap_or(""));
        }
        if request.action == "commit_reword" {
            return self.reword(
                &root,
                value,
                request.target.as_deref().unwrap_or(""),
                request.force,
            );
        }
        if request.action == "merge_squash" {
            return self.merge_squash(&root, &snapshot, value);
        }
        if request.action.starts_with("bisect_") {
            return self.bisect(&root, &snapshot, &request);
        }
        if request.action == "patch_apply" {
            return self.apply_patch(&root, value);
        }
        if request.action == "file_restore" {
            return crate::file_actions::restore(self, &root, value, start.unwrap_or(""));
        }
        if request.action == "discard_lines" {
            let lines = request
                .hunks
                .iter()
                .find(|item| item.path == value)
                .map_or(&[][..], |item| &item.lines[..]);
            return crate::selected_commit::discard(self, &root, &snapshot, value, lines);
        }
        if request.action == "commit_fixup" {
            return crate::selected_commit::fixup(
                self,
                &root,
                &snapshot,
                value,
                &request.paths,
                &request.hunks,
            );
        }
        if request.action == "branches_delete" {
            return self.delete_branches(&root, &snapshot, &request.branches);
        }
        if request.action == "commit_selected" {
            // Amending replaces the tip, so it follows the same rules as undo.
            if request.amend {
                let target = start.ok_or_else(|| {
                    AppError::new("invalid_request", "Choose the commit to amend.")
                })?;
                self.check_rewritable(&root, target, "amended")?;
            }
            return crate::selected_commit::commit(
                self,
                &root,
                &snapshot,
                value,
                &request.paths,
                &request.hunks,
                crate::selected_commit::CommitOptions {
                    amend: request.amend,
                    skip_hooks: request.skip_hooks,
                    sign_off: request.sign_off,
                },
            );
        }
        if matches!(
            request.action.as_str(),
            "ignore_file" | "ignore_folder" | "ignore_extension" | "discard_file"
        ) {
            return crate::file_actions::mutate_many(
                self,
                &root,
                &snapshot,
                &request.action,
                &request.paths,
            );
        }
        let files: Vec<&str> = request.paths.iter().map(String::as_str).collect();
        // Scope literal matching to user-selected files. A global literal mode is
        // inherited by Git's internal commands and breaks stash's own pathspecs.
        let literal_files: Vec<String> = request
            .paths
            .iter()
            .map(|path| format!(":(literal){path}"))
            .collect();
        // remote_branch_delete takes a remote-tracking ref and pushes a deletion of
        // that branch to its remote; resolved up front so the arguments can borrow it.
        let remote_branch = if request.action == "remote_branch_delete" {
            Some(remote_branch_target(&snapshot, value)?)
        } else {
            None
        };
        // With `base`, a branch is deleted only while it is still at that commit.
        let lease = match (&remote_branch, start) {
            (Some((_, refspec)), Some(oid)) => Some(format!("--force-with-lease={refspec}:{oid}")),
            _ => None,
        };
        // tag_push and tag_remote_delete name a tag; resolve its remote and refspec.
        let tag_target = if matches!(request.action.as_str(), "tag_push" | "tag_remote_delete") {
            Some(tag_target(
                &snapshot,
                value,
                request.target.as_deref(),
                request.action == "tag_push",
            )?)
        } else {
            None
        };
        let tag_message = request
            .target
            .as_deref()
            .map(str::trim)
            .filter(|message| !message.is_empty() && request.action == "tag_create");
        let mut args: Vec<&str> = match request.action.as_str() {
            "tag_push" | "tag_remote_delete" => match &tag_target {
                Some((remote, refspec)) if request.action == "tag_push" => {
                    vec!["push", remote, refspec]
                }
                Some((remote, refspec)) => vec!["push", remote, "--delete", refspec],
                None => unreachable!("resolved above"),
            },
            "remote_branch_delete" => match &remote_branch {
                Some((remote, refspec)) => {
                    let mut args = vec!["push"];
                    args.extend(lease.as_deref());
                    args.extend([remote.as_str(), "--delete", refspec]);
                    args
                }
                None => unreachable!("resolved above"),
            },
            "stage" => vec!["add", "--"],
            "unstage" => {
                if self.run(&root, &["rev-parse", "--verify", "HEAD"]).is_ok() {
                    vec!["restore", "--staged", "--"]
                } else {
                    vec!["rm", "--cached", "-r", "--ignore-unmatch", "--"]
                }
            }
            "discard" => {
                if files.iter().any(|path| {
                    !snapshot
                        .files
                        .iter()
                        .any(|f| f.path == *path && f.index != "?")
                }) {
                    return Err(AppError::new(
                        "invalid_request",
                        "Only tracked changes can be discarded.",
                    ));
                }
                vec!["restore", "--worktree", "--"]
            }
            "commit" => {
                if value.trim().is_empty() {
                    return Err(AppError::new(
                        "invalid_request",
                        "A commit message is required.",
                    ));
                }
                vec!["-c", "core.editor=true", "commit", "-m", value]
            }
            "branch_create" => {
                self.check_branch(&root, value)?;
                match start {
                    Some(start) => vec!["switch", "-c", value, start],
                    None => vec!["switch", "-c", value],
                }
            }
            "checkout" => {
                validate_ref(value)?;
                vec!["switch", value]
            }
            "checkout_detached" => {
                validate_oid(value)?;
                vec!["switch", "--detach", value]
            }
            "reset_to" => {
                self.check_reset(&root, value)?;
                // Later commits leave the branch; their changes stay staged.
                vec!["reset", "--soft", value]
            }
            "commit_undo" => {
                self.check_rewritable(&root, value, "undone")?;
                // Keeps the commit's changes staged; nothing in the worktree is lost.
                vec!["reset", "--soft", "HEAD~1"]
            }
            "checkout_remote" => {
                if !value.starts_with("refs/remotes/")
                    || value.ends_with("/HEAD")
                    || !snapshot
                        .references
                        .iter()
                        .any(|reference| reference.name == value)
                {
                    return Err(AppError::new(
                        "invalid_ref",
                        "Choose an existing remote branch.",
                    ));
                }
                vec!["switch", "--track", value]
            }
            "remote_add" | "remote_rename" | "remote_remove" => {
                let exists = |name: &str| snapshot.remotes.iter().any(|remote| remote == name);
                let target = request.target.as_deref().unwrap_or("");
                match request.action.as_str() {
                    "remote_add" => {
                        self.check_remote_name(&root, value)?;
                        if exists(value) {
                            return Err(AppError::new(
                                "invalid_request",
                                format!("A remote named {value} already exists."),
                            ));
                        }
                        validate_remote_url(target)?;
                        vec!["remote", "add", value, target]
                    }
                    "remote_rename" => {
                        if !exists(value) {
                            return Err(AppError::new(
                                "invalid_request",
                                "Choose a configured remote.",
                            ));
                        }
                        self.check_remote_name(&root, target)?;
                        if exists(target) {
                            return Err(AppError::new(
                                "invalid_request",
                                format!("A remote named {target} already exists."),
                            ));
                        }
                        vec!["remote", "rename", value, target]
                    }
                    _ => {
                        if !exists(value) {
                            return Err(AppError::new(
                                "invalid_request",
                                "Choose a configured remote.",
                            ));
                        }
                        vec!["remote", "remove", value]
                    }
                }
            }
            "branch_rename" => {
                validate_ref(value)?;
                if !snapshot
                    .references
                    .iter()
                    .any(|reference| reference.name == format!("refs/heads/{value}"))
                {
                    return Err(AppError::new(
                        "invalid_ref",
                        "Choose an existing local branch.",
                    ));
                }
                let target = request.target.as_deref().unwrap_or("");
                self.check_branch(&root, target)?;
                // Without -M, Git refuses to overwrite an existing branch.
                vec!["branch", "-m", value, target]
            }
            "branch_delete" => {
                validate_ref(value)?;
                let name = format!("refs/heads/{value}");
                if start.is_some_and(|oid| {
                    !snapshot
                        .references
                        .iter()
                        .any(|reference| reference.name == name && reference.oid == oid)
                }) {
                    return Err(AppError::new(
                        "stale_request",
                        format!("{value} has changed, so it was not deleted."),
                    ));
                }
                if request.force {
                    vec!["branch", "-D", value]
                } else {
                    vec!["branch", "-d", value]
                }
            }
            "tag_create" => {
                validate_ref(value)?;
                // With a message the tag is annotated (and signed if tag.gpgSign is set).
                let mut args = vec!["tag"];
                if let Some(message) = tag_message {
                    args.extend(["-a", "-m", message]);
                }
                args.push(value);
                args.extend(start);
                args
            }
            "tag_delete" => {
                validate_ref(value)?;
                vec!["tag", "-d", value]
            }
            "submodule_add" => {
                validate_remote_url(value)?;
                let destination = request.target.as_deref().unwrap_or("");
                validate_submodule_path(&root, destination)?;
                validate_metadata_file(&root, ".gitmodules")?;
                if root.join(destination).exists() {
                    return Err(AppError::new(
                        "invalid_path",
                        "Choose a new submodule folder.",
                    ));
                }
                vec!["submodule", "add", "--", value, destination]
            }
            "submodule_remove" => {
                validate_submodule_path(&root, value)?;
                validate_metadata_file(&root, ".gitmodules")?;
                let literal = format!(":(literal){value}");
                let entry = self.text(&root, &["ls-files", "--stage", "--", &literal])?;
                if !self
                    .linked(path)?
                    .submodules
                    .iter()
                    .any(|item| item.path == value)
                    || !entry.starts_with("160000 ")
                {
                    return Err(AppError::new(
                        "invalid_path",
                        "Choose a top-level submodule listed by this repository.",
                    ));
                }
                // No --force: Git refuses modified or untracked submodule files.
                return self.text(&root, &["rm", "--", &literal]);
            }
            // Check out every submodule at the commit the repository records.
            "submodule_update" => {
                let mut args = vec!["submodule", "update", "--init", "--recursive"];
                if !value.is_empty() {
                    // One submodule: it must be one Git lists for this repository.
                    if !self
                        .linked(path)?
                        .submodules
                        .iter()
                        .any(|item| item.path == value)
                    {
                        return Err(AppError::new(
                            "invalid_request",
                            "Choose a submodule of this repository.",
                        ));
                    }
                    args.extend(["--", value]);
                }
                args
            }
            // Download the large files for the checked-out commit.
            "lfs_pull" => vec!["lfs", "pull"],
            "lfs_install" => vec!["lfs", "install", "--local"],
            "lfs_track" | "lfs_untrack" => {
                validate_metadata_file(&root, ".gitattributes")?;
                validate_file_path(value)?;
                if value.is_empty()
                    || value.starts_with('-')
                    || value.contains('\\')
                    || value
                        .split('/')
                        .any(|part| part.eq_ignore_ascii_case(".git"))
                    || value.chars().any(char::is_control)
                    || value.len() > 1000
                {
                    return Err(AppError::new(
                        "invalid_request",
                        "Enter a file pattern such as *.psd.",
                    ));
                }
                vec![
                    "lfs",
                    if request.action == "lfs_track" {
                        "track"
                    } else {
                        "untrack"
                    },
                    "--",
                    value,
                ]
            }
            "fetch" => {
                if value.is_empty() {
                    vec!["fetch", "--all", "--prune"]
                } else if snapshot.remotes.iter().any(|remote| remote == value) {
                    vec!["fetch", "--prune", value]
                } else {
                    return Err(AppError::new(
                        "invalid_request",
                        "Select a configured remote.",
                    ));
                }
            }
            // Like GitHub Desktop: fast-forward when possible, otherwise merge,
            // or rebase when the repository's pull.rebase setting asks for it.
            "pull" => {
                let rebase = self
                    .text(&root, &["config", "--get", "pull.rebase"])
                    .is_ok_and(|setting| matches!(setting.trim(), "true" | "merges"));
                if rebase {
                    vec!["pull", "--rebase"]
                } else {
                    vec!["-c", "core.editor=true", "pull", "--no-rebase", "--no-edit"]
                }
            }
            "pull_ff_only" => vec!["pull", "--ff-only"],
            "push" => {
                if snapshot.upstream.is_some() {
                    vec!["push"]
                } else {
                    validate_ref(value)?;
                    if !snapshot.remotes.iter().any(|r| r == value) {
                        return Err(AppError::new(
                            "invalid_request",
                            "Select a configured remote.",
                        ));
                    }
                    vec!["push", "--set-upstream", value, "HEAD"]
                }
            }
            "merge" => {
                validate_ref(value)?;
                vec!["merge", "--no-edit", value]
            }
            "merge_abort" => {
                if snapshot.operation.as_deref() != Some("merge") {
                    return Err(AppError::new("invalid_request", "No merge is in progress."));
                }
                vec!["merge", "--abort"]
            }
            "merge_continue" => {
                if snapshot.operation.as_deref() != Some("merge") {
                    return Err(AppError::new("invalid_request", "Only merge continuation is supported. Complete other operations in your terminal."));
                }
                vec!["-c", "core.editor=true", "commit", "--no-edit"]
            }
            "operation_continue" | "operation_abort" | "operation_skip" => {
                let step = match request.action.as_str() {
                    "operation_continue" => "--continue",
                    "operation_abort" => "--abort",
                    _ => "--skip",
                };
                match (snapshot.operation.as_deref(), step) {
                    (None, _) => {
                        return Err(AppError::new(
                            "invalid_request",
                            "No Git operation is in progress.",
                        ))
                    }
                    (Some("merge"), "--continue") => vec!["commit", "--no-edit"],
                    (Some("merge"), "--abort") => vec!["merge", "--abort"],
                    (Some(operation @ ("rebase" | "cherry-pick" | "revert")), step) => {
                        vec![operation, step]
                    }
                    _ => return Err(AppError::new(
                        "invalid_request",
                        "GitKitten cannot do that for this operation. Finish it in your terminal.",
                    )),
                }
            }
            "cherry_pick_many" => {
                if request.oids.is_empty() || request.oids.len() > 100 {
                    return Err(AppError::new(
                        "invalid_request",
                        "Choose between 1 and 100 commits to cherry-pick.",
                    ));
                }
                let mut seen = std::collections::HashSet::new();
                for oid in &request.oids {
                    validate_oid(oid)?;
                    if !seen.insert(oid) {
                        return Err(AppError::new(
                            "invalid_request",
                            "Each commit can be picked once.",
                        ));
                    }
                    let parents = self
                        .text(&root, &["rev-list", "--parents", "-n", "1", oid, "--"])
                        .map_err(|_| {
                            AppError::new("invalid_oid", "One of the commits no longer exists.")
                        })?;
                    if parents.split_whitespace().count() != 2 {
                        return Err(AppError::new(
                            "invalid_request",
                            "Merge and root commits cannot be cherry-picked in GitKitten.",
                        ));
                    }
                }
                // Applied in the order given: the frontend sends them oldest first.
                let mut args = vec!["cherry-pick"];
                args.extend(request.oids.iter().map(String::as_str));
                args
            }
            "cherry_pick" | "revert" => {
                validate_oid(value)?;
                let parents = self
                    .text(&root, &["rev-list", "--parents", "-n", "1", value, "--"])
                    .map_err(|_| AppError::new("invalid_oid", "That commit no longer exists."))?;
                let cherry_pick = request.action == "cherry_pick";
                if parents.split_whitespace().count() > 2 {
                    return Err(AppError::new(
                        "invalid_request",
                        if cherry_pick {
                            "Merge commits cannot be cherry-picked in GitKitten."
                        } else {
                            "Merge commits cannot be reverted in GitKitten."
                        },
                    ));
                }
                if cherry_pick {
                    vec!["cherry-pick", value]
                } else {
                    vec!["revert", "--no-edit", value]
                }
            }
            "rebase" => {
                validate_ref(value)?;
                if self
                    .run(&root, &["symbolic-ref", "--quiet", "HEAD"])
                    .is_err()
                {
                    return Err(AppError::new(
                        "invalid_request",
                        "Check out a branch before rebasing.",
                    ));
                }
                let target = format!("{value}^{{commit}}");
                self.run(&root, &["rev-parse", "--verify", "--quiet", &target])
                    .map_err(|_| {
                        AppError::new("invalid_ref", "Choose an existing branch to rebase onto.")
                    })?;
                // Keep merge commits instead of flattening them.
                vec!["rebase", "--rebase-merges", value]
            }
            "mergetool" => {
                if !files.iter().all(|p| {
                    snapshot
                        .files
                        .iter()
                        .any(|f| f.path == *p && f.conflicted())
                }) {
                    return Err(AppError::new(
                        "invalid_request",
                        "Choose a conflicted file.",
                    ));
                }
                vec!["mergetool", "--no-prompt", "--"]
            }
            "stash_save" => vec![
                "stash",
                "push",
                "--include-untracked",
                "-m",
                if value.is_empty() {
                    "GitKitten stash"
                } else {
                    value
                },
            ],
            "stash_apply" | "stash_pop" | "stash_drop" => {
                if !snapshot.stashes.iter().any(|s| s.name == value) {
                    return Err(AppError::new("invalid_request", "Stash no longer exists."));
                }
                if let Some(expected) = request.expected.as_deref() {
                    validate_oid(expected)?;
                    if self.text(&root, &["rev-parse", "--verify", value])? != expected {
                        return Err(AppError::new(
                            "stale_stash",
                            "The stash list changed. Reopen the stash preview before continuing.",
                        ));
                    }
                }
                vec![
                    "stash",
                    match request.action.as_str() {
                        "stash_apply" => "apply",
                        "stash_pop" => "pop",
                        _ => "drop",
                    },
                    value,
                ]
            }
            _ => {
                return Err(AppError::new(
                    "invalid_request",
                    "Unsupported Git operation",
                ))
            }
        };
        // A stash may be limited to some files; with none it takes everything.
        if request.action == "stash_save" && !files.is_empty() {
            for file in &files {
                if !snapshot.files.iter().any(|f| f.path == *file) {
                    return Err(AppError::new(
                        "invalid_request",
                        "The selected file is no longer in the change list.",
                    ));
                }
            }
            args.push("--");
            args.extend(literal_files.iter().map(String::as_str));
        }
        if matches!(
            request.action.as_str(),
            "stage" | "unstage" | "discard" | "mergetool"
        ) {
            if files.is_empty() {
                return Err(AppError::new(
                    "invalid_request",
                    "Select at least one file.",
                ));
            }
            for file in &files {
                if !snapshot
                    .files
                    .iter()
                    .any(|f| f.path == *file || f.original_path.as_deref() == Some(file))
                {
                    return Err(AppError::new(
                        "invalid_request",
                        "The selected file is no longer in the change list.",
                    ));
                }
            }
            args.extend(literal_files.iter().map(String::as_str));
        }
        if let Some(mode) = request.changes.as_deref() {
            let pulling = matches!(request.action.as_str(), "pull" | "pull_ff_only");
            if !matches!(mode, "stash" | "move")
                || (pulling && mode != "move")
                || !matches!(
                    request.action.as_str(),
                    "checkout"
                        | "checkout_remote"
                        | "checkout_detached"
                        | "branch_create"
                        | "pull"
                        | "pull_ff_only"
                )
            {
                return Err(AppError::new(
                    "invalid_request",
                    "Choose whether to stash or move changes when switching branches.",
                ));
            }
            let note = format!("GitKitten: changes on {}", snapshot.branch);
            // A pull puts changes aside only once it has downloaded.
            let saved = if snapshot.files.is_empty() || pulling {
                None
            } else {
                self.stash_changes(&root, &note)?
            };
            if let Some(saved) = saved.as_deref() {
                let switched = self.text(&root, &args).map_err(|error| AppError::new(
                    "switch_failed", format!("{} Your changes are safe in the stash: {}. Apply it from Repository to restore your work.", error.message, note),
                ))?;
                if mode == "move" {
                    self.run(&root, &["stash", "apply", "--index", saved]).map_err(|error| AppError::new(
                        "changes_conflict", format!("Switched branches, but your changes need attention: {} A recovery copy remains in the stash: {}. Resolve conflicts in Changes before continuing.", error.message, note),
                    ))?;
                    if self.text(&root, &["rev-parse", "refs/stash"])?.trim() == saved {
                        self.run(&root, &["stash", "drop", "stash@{0}"])?;
                    }
                }
                return Ok(switched);
            }
        }
        if request.action == "push" && !request.tags.is_empty() {
            // Like GitHub Desktop: tags made in the app go to the branch's remote
            // after the branch, each by its full name so nothing else is pushed.
            let remote = snapshot
                .upstream
                .as_deref()
                .and_then(|upstream| {
                    snapshot
                        .remotes
                        .iter()
                        .filter(|remote| upstream.starts_with(&format!("{remote}/")))
                        .max_by_key(|remote| remote.len())
                        .map(String::as_str)
                })
                .unwrap_or(value);
            let mut refspecs = Vec::new();
            for tag in &request.tags {
                refspecs.push(self::tag_target(&snapshot, tag, Some(remote), true)?.1);
            }
            let pushed = self.text(&root, &args)?;
            let mut tag_args = vec!["push", remote];
            tag_args.extend(refspecs.iter().map(String::as_str));
            let tagged = self.text(&root, &tag_args)?;
            return Ok([pushed, tagged]
                .into_iter()
                .filter(|text| !text.is_empty())
                .collect::<Vec<_>>()
                .join("\n"));
        }
        if matches!(request.action.as_str(), "pull" | "pull_ff_only") {
            return self.pull(&root, &snapshot, &args, request.changes.is_some());
        }
        // Like GitHub Desktop, commits picked for another branch go there: switch to it
        // first, or with `base`, create it there as a new branch.
        if matches!(request.action.as_str(), "cherry_pick" | "cherry_pick_many") {
            if let Some(target) = cherry_pick_target(&request, &snapshot) {
                self.switch_for_cherry_pick(&root, &snapshot, target, start)?;
            }
        }
        self.text(&root, &args)
    }
    /// Switches to the local branch `target` before commits are picked onto it, or
    /// creates it at `start` and switches to it. Tracked changes would come along
    /// and could meet the picked commits, so they must be committed or stashed first.
    fn switch_for_cherry_pick(
        &self,
        root: &Path,
        snapshot: &Snapshot,
        target: &str,
        start: Option<&str>,
    ) -> Result<()> {
        if snapshot.files.iter().any(|f| f.index != "?") {
            return Err(AppError::new(
                "invalid_request",
                format!("Commit or stash your changes before cherry-picking to {target}."),
            ));
        }
        if let Some(start) = start {
            // A new branch: `start` is already a validated full commit ID.
            self.check_branch(root, target)?;
            return self.run(root, &["switch", "-c", target, start]).map(|_| ());
        }
        validate_ref(target)?;
        if self
            .text(
                root,
                &[
                    "rev-parse",
                    "--verify",
                    "--quiet",
                    &format!("refs/heads/{target}"),
                ],
            )
            .map_or(true, |oid| oid.is_empty())
        {
            return Err(AppError::new(
                "invalid_ref",
                "Choose an existing local branch to cherry-pick to.",
            ));
        }
        self.run(root, &["switch", target]).map(|_| ())
    }
    /// Does what `git pull` does in two steps, so that downloading can be
    /// cancelled while the merge or rebase after it always finishes. `args` is
    /// the equivalent `git pull`, used as it is for less common setups. With
    /// `carry`, local changes step aside for the local part and come back after.
    fn pull(&self, root: &Path, snapshot: &Snapshot, args: &[&str], carry: bool) -> Result<String> {
        let finish = |step: &dyn Fn() -> Result<String>| {
            if carry && !snapshot.files.is_empty() {
                self.carry_changes(root, &snapshot.branch, step)
            } else {
                step()
            }
        };
        let get = |key: &str| {
            self.text(root, &["config", "--get-all", key])
                .unwrap_or_default()
        };
        let remote = Self::upstream_parts(snapshot).map(|(remote, _)| remote);
        let merges = get(&format!("branch.{}.merge", snapshot.branch));
        let Some(remote) = remote.filter(|remote| {
            merges.lines().count() == 1
                && get(&format!("branch.{}.remote", snapshot.branch)) == *remote
                && matches!(get("submodule.recurse").as_str(), "" | "false")
                && self.run(root, &["rev-parse", "--verify", "HEAD"]).is_ok()
        }) else {
            transfer::settle()?;
            return finish(&|| self.text(root, args));
        };
        self.run(root, &["fetch", &remote])?;
        let tip = |name: &str| self.text(root, &["rev-parse", "--verify", "--quiet", name]);
        let fetched = tip("FETCH_HEAD")?;
        if tip("@{upstream}").ok().as_ref() != Some(&fetched) {
            return finish(&|| self.text(root, args));
        }
        let ff = get("pull.ff");
        let steps = if args.contains(&"--rebase") {
            vec!["rebase"]
        } else {
            let mut steps = vec!["-c", "core.editor=true", "merge", "--no-edit"];
            match ff.lines().last() {
                _ if args.contains(&"--ff-only") => steps.push("--ff-only"),
                Some("only") => steps.push("--ff-only"),
                Some("false") => steps.push("--no-ff"),
                Some("true") => steps.push("--ff"),
                _ => {}
            }
            // By this name Git writes the same merge message as `git pull`.
            steps.push("FETCH_HEAD");
            steps
        };
        finish(&|| {
            let output = self.run_with_env(root, &steps, None, &[("GIT_REFLOG_ACTION", "pull")])?;
            Ok(String::from_utf8_lossy(&output).trim_end().into())
        })
    }
    /// Stash every change, untracked files included. `None` when Git had nothing
    /// to stash (as with changes inside a submodule), so that an older stash is
    /// never mistaken for the new one.
    fn stash_changes(&self, root: &Path, note: &str) -> Result<Option<String>> {
        let latest = || {
            self.text(root, &["rev-parse", "--verify", "--quiet", "refs/stash"])
                .ok()
        };
        let before = latest();
        self.run(root, &["stash", "push", "--include-untracked", "-m", note])?;
        Ok(latest().filter(|saved| Some(saved) != before.as_ref()))
    }
    /// Put local changes aside while `step` runs, then bring them back. Whenever
    /// they cannot come back cleanly the stash is kept, and the error names it.
    fn carry_changes(
        &self,
        root: &Path,
        branch: &str,
        step: &dyn Fn() -> Result<String>,
    ) -> Result<String> {
        transfer::settle()?;
        let note = format!("GitKitten: changes before pulling {branch}");
        let Some(saved) = self.stash_changes(root, &note)? else {
            return step();
        };
        let restore = || -> Result<()> {
            if let Err(error) = self.run(root, &["stash", "apply", "--index", &saved]) {
                // Only the staged half did not fit: bring everything back unstaged.
                if !error.message.contains("without --index") {
                    return Err(error);
                }
                self.run(root, &["stash", "apply", &saved])?;
            }
            if self.text(root, &["rev-parse", "refs/stash"])? == saved {
                self.run(root, &["stash", "drop", "stash@{0}"])?;
            }
            Ok(())
        };
        let kept = format!("Your changes are safe in the stash “{note}”");
        match step() {
            Ok(output) => match restore() {
                Ok(()) => Ok(output),
                Err(error) => {
                    let conflicts = self
                        .text(root, &["ls-files", "--unmerged"])
                        .is_ok_and(|files| !files.is_empty());
                    Err(AppError::new(
                        "changes_conflict",
                        if conflicts {
                            format!("Pulled, but some of your changes conflict with the new commits. Resolve the marked files in Changes. {kept} until you drop it.")
                        } else {
                            format!("Pulled, but your changes could not be put back. {kept}; apply it from Repository. {}", error.message)
                        },
                    ))
                }
            },
            Err(error) => {
                let git_dir = PathBuf::from(self.text(root, &["rev-parse", "--absolute-git-dir"])?);
                if operation_state(&git_dir).is_some() {
                    return Err(AppError::new(
                        "changes_stashed",
                        format!("The pull stopped on conflicts. Resolve them in Changes and continue. {kept}; apply it from Repository afterwards."),
                    ));
                }
                match restore() {
                    Ok(()) => Err(error),
                    Err(_) => Err(AppError::new(
                        &error.code,
                        format!("{} {kept}; apply it from Repository.", error.message),
                    )),
                }
            }
        }
    }
    /// Clone into a folder that does not exist or is empty, with its submodules.
    /// Cancelling removes what was downloaded. A submodule that cannot be
    /// downloaded does not undo the clone; the result says why.
    pub fn clone_repository(&self, remote: &str, destination: &str) -> Result<Created> {
        let target = Path::new(destination);
        let parent = target
            .parent()
            .ok_or_else(|| AppError::new("invalid_path", "Select a destination folder."))?;
        let existed = target.exists();
        if existed
            && std::fs::read_dir(target)
                .map_err(io_error)?
                .next()
                .is_some()
        {
            return Err(AppError::new(
                "invalid_path",
                "Clone destination must be empty.",
            ));
        }
        let cloned = self
            .run(parent, &["clone", "--", remote, destination])
            .and_then(|_| {
                if !target.join(".gitmodules").is_file() {
                    return Ok(None);
                }
                match self.run(target, &["submodule", "update", "--init", "--recursive"]) {
                    Ok(_) => Ok(None),
                    Err(error) if error.code == "cancelled" => Err(error),
                    Err(error) => Ok(Some(error.message)),
                }
            });
        match cloned {
            Ok(submodule_error) => Ok(Created {
                path: self.root(destination)?.to_string_lossy().into(),
                submodule_error,
            }),
            Err(error) => {
                if error.code == "cancelled" {
                    remove_clone(target, existed);
                }
                Err(error)
            }
        }
    }
    /// Changed working files over [`LARGE_FILE_WARNING`] that Git LFS does not
    /// handle, largest first.
    fn large_files(&self, root: &Path, files: &[FileChange]) -> Vec<LargeFile> {
        let mut large: Vec<LargeFile> = files
            .iter()
            .filter(|file| file.worktree != "D" && file.index != "D")
            .filter_map(|file| {
                let size = std::fs::metadata(paths::join(root, &file.path)).ok()?.len();
                (size > LARGE_FILE_WARNING).then(|| LargeFile {
                    path: file.path.clone(),
                    size,
                })
            })
            .collect();
        if !large.is_empty() {
            let mut args = vec!["check-attr", "filter", "--"];
            args.extend(large.iter().map(|file| file.path.as_str()));
            let lfs: Vec<String> = self
                .text(root, &args)
                .unwrap_or_default()
                .lines()
                .filter_map(|line| line.strip_suffix(": filter: lfs"))
                .map(str::to_owned)
                .collect();
            large.retain(|file| !lfs.contains(&file.path));
            large.sort_by_key(|file| std::cmp::Reverse(file.size));
        }
        large
    }

    /// The upstream's remote and branch: `origin/feature/x` is origin's
    /// `feature/x`. The longest matching remote name wins.
    fn upstream_parts(snapshot: &Snapshot) -> Option<(String, String)> {
        let upstream = snapshot.upstream.as_deref()?;
        let remote = snapshot
            .remotes
            .iter()
            .filter(|remote| upstream.starts_with(&format!("{remote}/")))
            .max_by_key(|remote| remote.len())?;
        Some((remote.clone(), upstream[remote.len() + 1..].to_owned()))
    }

    /// Replace the upstream branch with this one, but only if it still points
    /// where the user last saw it (`expected`). A background fetch may have
    /// moved the remote-tracking ref since, so the lease names the commit
    /// explicitly instead of trusting that ref, and `--force-if-includes`
    /// refuses to drop remote work never fetched into this branch.
    fn push_force_lease(&self, root: &Path, snapshot: &Snapshot, expected: &str) -> Result<String> {
        validate_oid(expected)?;
        let (remote, branch) = Self::upstream_parts(snapshot).ok_or_else(|| {
            AppError::new(
                "invalid_request",
                "Publish the branch before force pushing.",
            )
        })?;
        validate_ref(&branch)?;
        let tracking = format!("refs/remotes/{remote}/{branch}");
        let current = self.text(root, &["rev-parse", "--verify", "--quiet", &tracking])?;
        if current.trim() != expected {
            return Err(AppError::new(
                "stale_request",
                "The remote branch changed since you last looked. Review its new commits before force pushing.",
            ));
        }
        let lease = format!("--force-with-lease=refs/heads/{branch}:{expected}");
        let destination = format!("HEAD:refs/heads/{branch}");
        self.text(
            root,
            &["push", "--force-if-includes", &lease, &remote, &destination],
        )
    }

    /// Rewrite the current branch's commits after `base` following `plan`, with
    /// Git's own interactive rebase so conflicts stop it like any rebase. Only
    /// unpushed history on a branch, with no merges, may be rewritten.
    fn rebase_interactive(
        &self,
        root: &Path,
        snapshot: &Snapshot,
        base: &str,
        plan: &[RebaseStep],
        allow_pushed: bool,
    ) -> Result<String> {
        validate_oid(base)?;
        let invalid = |message: &str| Err(AppError::new("invalid_request", message));
        if self
            .run(root, &["symbolic-ref", "--quiet", "HEAD"])
            .is_err()
        {
            return invalid("Check out a branch before rewriting its commits.");
        }
        if !snapshot.files.is_empty() {
            return invalid("Commit or stash your changes before rewriting commits.");
        }
        if self
            .run(root, &["merge-base", "--is-ancestor", base, "HEAD"])
            .is_err()
        {
            return invalid("Choose a commit from the current branch's history.");
        }
        let range = format!("{base}..HEAD");
        let merges: Vec<String> = self
            .text(root, &["rev-list", "--merges", "--first-parent", &range])?
            .lines()
            .map(str::to_owned)
            .collect();
        // With merges, the plan covers the branch's own line (first parents);
        // the merged-in commits are replayed as they are, merges included.
        let mut list = vec!["rev-list", "--reverse", "--topo-order"];
        if !merges.is_empty() {
            list.push("--first-parent");
        }
        list.push(&range);
        let commits: Vec<String> = self.text(root, &list)?.lines().map(str::to_owned).collect();
        // Git reads the plan from an environment variable, which Windows limits
        // to 32,767 characters: about 46 a commit.
        if commits.len() > MAX_REWRITE {
            return Err(AppError::new(
                "invalid_request",
                format!(
                    "Rewrite at most {MAX_REWRITE} commits at a time: start from a later commit."
                ),
            ));
        }
        let all = self.text(root, &["rev-list", "--count", &range])?;
        let unpushed = self.text(root, &["rev-list", "--count", &range, "--not", "--remotes"])?;
        if all.trim() != unpushed.trim() && !allow_pushed {
            return Err(AppError::new(
                "already_pushed",
                "Some of these commits have already been pushed. Rewriting them changes shared history; confirm to continue, then force push.",
            ));
        }
        let mut planned: Vec<&str> = plan.iter().map(|step| step.oid.as_str()).collect();
        planned.sort_unstable();
        let mut expected: Vec<&str> = commits.iter().map(String::as_str).collect();
        expected.sort_unstable();
        if commits.is_empty() || planned != expected {
            return Err(AppError::new(
                "stale_request",
                "The branch changed since you opened this. Close it and try again.",
            ));
        }
        if !merges.is_empty() {
            let order: Vec<&str> = plan.iter().map(|step| step.oid.as_str()).collect();
            if order != commits.iter().map(String::as_str).collect::<Vec<_>>() {
                return invalid("Commits cannot be reordered across a merge. Keep their order.");
            }
            if plan
                .iter()
                .any(|step| merges.contains(&step.oid) && step.action != "pick")
            {
                return invalid("Merge commits can only be kept.");
            }
        }
        let mut kept = false;
        let mut todo = String::new();
        for step in plan {
            validate_oid(&step.oid)?;
            match step.action.as_str() {
                "pick" => kept = true,
                "squash" | "fixup" if !kept => {
                    return invalid("The first kept commit cannot be squashed into an earlier one.")
                }
                "squash" | "fixup" | "drop" => {}
                _ => return invalid("Choose pick, squash, fixup or drop for each commit."),
            }
            todo.push_str(&format!("{} {}\n", step.action, step.oid));
        }
        if !kept {
            return invalid("Keep at least one commit.");
        }
        if !merges.is_empty() {
            // Let Git write the merge-preserving todo, then change only the verbs
            // of the commits the plan names: `oid action` pairs from checked IDs.
            let changes: String = plan
                .iter()
                .filter(|step| step.action != "pick")
                .map(|step| format!("{} {} ", step.oid, step.action))
                .collect();
            return self
                .run_with_env(
                    root,
                    &[
                        "rebase",
                        "--interactive",
                        "--rebase-merges",
                        "--no-autosquash",
                        base,
                    ],
                    None,
                    &[
                        ("GIT_SEQUENCE_EDITOR", MERGE_TODO_EDITOR),
                        ("GITKITTEN_REBASE_CHANGES", &changes),
                    ],
                )
                .map(|output| String::from_utf8_lossy(&output).into_owned());
        }
        // Git runs the sequence editor through its shell with the todo file as
        // $1. This fixed script only copies the plan, built above from checked
        // commit IDs and verbs, out of the environment.
        self.run_with_env(
            root,
            &["rebase", "--interactive", "--no-autosquash", base],
            None,
            &[
                (
                    "GIT_SEQUENCE_EDITOR",
                    "f() { printf '%s' \"$GITKITTEN_REBASE_TODO\" > \"$1\"; }; f",
                ),
                ("GITKITTEN_REBASE_TODO", &todo),
            ],
        )
        .map(|output| String::from_utf8_lossy(&output).into_owned())
    }

    /// Only the current tip, with exactly one parent, that no remote branch
    /// contains may be undone or amended. `verb` names the action in errors.
    /// Reset may move the branch back to an earlier commit of its own history,
    /// but never past a commit that a remote branch already has.
    fn check_reset(&self, root: &Path, value: &str) -> Result<()> {
        validate_oid(value)?;
        if self
            .run(root, &["merge-base", "--is-ancestor", value, "HEAD"])
            .is_err()
        {
            return Err(AppError::new(
                "invalid_request",
                "Choose a commit from the current branch's history.",
            ));
        }
        if self.text(root, &["rev-parse", "--verify", "HEAD"])? == value {
            return Err(AppError::new(
                "invalid_request",
                "This is already the latest commit.",
            ));
        }
        let range = format!("{value}..HEAD");
        let later = self.text(root, &["rev-list", "--count", &range])?;
        let unpushed = self.text(root, &["rev-list", "--count", &range, "--not", "--remotes"])?;
        if later != unpushed {
            return Err(AppError::new(
                "already_pushed",
                "Some later commits have already been pushed. Revert them instead, so everyone keeps the same history.",
            ));
        }
        Ok(())
    }
    pub(crate) fn check_rewritable(&self, root: &Path, value: &str, verb: &str) -> Result<()> {
        validate_oid(value)?;
        let head = self.text(root, &["rev-parse", "--verify", "HEAD"])?;
        if head != value {
            return Err(AppError::new(
                "stale_request",
                "This is no longer the latest commit. Refresh and try again.",
            ));
        }
        let parents = self.text(root, &["rev-list", "--parents", "-n", "1", value])?;
        match parents.split_whitespace().count() {
            2 => {}
            1 => {
                return Err(AppError::new(
                    "invalid_request",
                    format!("The first commit in a repository cannot be {verb}."),
                ))
            }
            _ => {
                return Err(AppError::new(
                    "invalid_request",
                    format!("Merge commits cannot be {verb}. Revert the merge instead."),
                ))
            }
        }
        let remote = self.text(
            root,
            &[
                "for-each-ref",
                "--contains",
                value,
                "--format=%(refname)",
                "refs/remotes",
            ],
        )?;
        if !remote.is_empty() {
            return Err(AppError::new(
                "already_pushed",
                "This commit has already been pushed. Revert it instead, so everyone keeps the same history.",
            ));
        }
        Ok(())
    }
    /// Give an unpushed commit on the current branch a new message. The commit
    /// and every later commit descending from it are recreated with the same
    /// trees, parents (rewritten), authors and messages, so the index and working
    /// tree are untouched; only the branch moves, guarded by its old value.
    fn reword(&self, root: &Path, oid: &str, message: &str, allow_pushed: bool) -> Result<String> {
        validate_oid(oid)?;
        if message.trim().is_empty() {
            return Err(AppError::new(
                "invalid_request",
                "A commit message is required.",
            ));
        }
        let branch = self
            .text(root, &["symbolic-ref", "-q", "HEAD"])
            .ok()
            .filter(|name| name.starts_with("refs/heads/"))
            .ok_or_else(|| {
                AppError::new("invalid_request", "Check out a branch to edit its commits.")
            })?;
        let head = self.text(root, &["rev-parse", "--verify", "HEAD"])?;
        if self
            .run(root, &["merge-base", "--is-ancestor", oid, "HEAD"])
            .is_err()
        {
            return Err(AppError::new(
                "invalid_request",
                "Choose a commit from the current branch's history.",
            ));
        }
        let pushed = self.text(
            root,
            &[
                "for-each-ref",
                "--contains",
                oid,
                "--format=%(refname)",
                "refs/remotes",
            ],
        )?;
        if !pushed.is_empty() && !allow_pushed {
            return Err(AppError::new(
                "already_pushed",
                "This commit has already been pushed. Changing its message rewrites shared history; confirm to continue, then force push.",
            ));
        }
        let range = format!("{oid}..HEAD");
        let later = self.text(
            root,
            &[
                "rev-list",
                "--topo-order",
                "--reverse",
                "--ancestry-path",
                &range,
            ],
        )?;
        let mut rewritten: HashMap<String, String> = HashMap::new();
        let first = self.recommit(root, oid, Some(message), None, &rewritten)?;
        rewritten.insert(oid.to_owned(), first);
        for commit in later.lines().filter(|line| !line.is_empty()) {
            let copy = self.recommit(root, commit, None, None, &rewritten)?;
            rewritten.insert(commit.to_owned(), copy);
        }
        let new_head = rewritten.get(&head).cloned().ok_or_else(|| {
            AppError::new(
                "invalid_request",
                "The branch moved. Refresh and try again.",
            )
        })?;
        self.run(
            root,
            &[
                "update-ref",
                "-m",
                "GitKitten: edit commit message",
                &branch,
                &new_head,
                &head,
            ],
        )?;
        Ok(String::new())
    }
    /// Copy one commit with its author, mapping rewritten parents and optionally
    /// replacing its message or tree. Returns the new commit ID.
    pub(crate) fn recommit(
        &self,
        root: &Path,
        oid: &str,
        message: Option<&str>,
        tree: Option<&str>,
        rewritten: &HashMap<String, String>,
    ) -> Result<String> {
        let raw = self.run(root, &["cat-file", "commit", oid])?;
        let raw = String::from_utf8_lossy(&raw);
        let (headers, original) = raw.split_once("\n\n").unwrap_or((&raw, ""));
        let header = |name: &str| -> Vec<String> {
            headers
                .lines()
                .filter_map(|line| line.strip_prefix(name))
                .map(str::to_owned)
                .collect()
        };
        let tree = tree
            .map(str::to_owned)
            .or_else(|| header("tree ").into_iter().next())
            .unwrap_or_default();
        let author = header("author ").into_iter().next().unwrap_or_default();
        // "Name <email> 1700000000 +0100"
        let (identity, date) = author
            .rsplit_once('>')
            .map(|(who, when)| (format!("{who}>"), when.trim().to_owned()))
            .unwrap_or_default();
        let (name, email) = identity
            .rsplit_once(" <")
            .map(|(name, email)| (name.to_owned(), email.trim_end_matches('>').to_owned()))
            .unwrap_or_default();
        let parents: Vec<String> = header("parent ")
            .into_iter()
            .map(|parent| rewritten.get(&parent).cloned().unwrap_or(parent))
            .collect();
        let mut args = vec!["commit-tree".to_owned(), tree];
        for parent in parents {
            args.push("-p".into());
            args.push(parent);
        }
        args.extend(["-F".into(), "-".into()]);
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        let text = message.map_or_else(
            || original.to_owned(),
            |text| format!("{}\n", text.trim_end()),
        );
        let output = self.run_with_env(
            root,
            &args,
            Some(text.as_bytes()),
            &[
                ("GIT_AUTHOR_NAME", &name),
                ("GIT_AUTHOR_EMAIL", &email),
                ("GIT_AUTHOR_DATE", &date),
            ],
        )?;
        Ok(String::from_utf8_lossy(&output).trim().to_owned())
    }
    /// Read commit signing from the global Git configuration (`scope` is
    /// `--global`, or `--file <path>` in tests).
    pub fn signing(&self, scope: &[&str]) -> Signing {
        let get = |key: &str| {
            let mut args = vec!["config"];
            args.extend_from_slice(scope);
            args.extend(["--get", key]);
            self.text(Path::new("."), &args).unwrap_or_default()
        };
        let format = get("gpg.format");
        Signing {
            enabled: matches!(
                get("commit.gpgsign").to_ascii_lowercase().as_str(),
                "true" | "yes" | "on" | "1"
            ),
            format: if format.is_empty() {
                "openpgp".into()
            } else {
                format
            },
            key: get("user.signingkey"),
        }
    }
    /// Turn commit signing on or off for every repository, with its format and key.
    pub fn set_signing(&self, scope: &[&str], signing: &Signing) -> Result<()> {
        if !SIGNING_FORMATS.contains(&signing.format.as_str()) {
            return Err(AppError::new(
                "invalid_request",
                "Choose GPG, SSH or X.509 signing.",
            ));
        }
        let key = signing.key.trim();
        if key.len() > 4096 || key.chars().any(char::is_control) {
            return Err(AppError::new(
                "invalid_request",
                "The signing key must be a single line.",
            ));
        }
        if signing.enabled && signing.format == "ssh" && key.is_empty() {
            return Err(AppError::new(
                "invalid_request",
                "SSH signing needs a key: the path of your public key, such as ~/.ssh/id_ed25519.pub.",
            ));
        }
        let set = |name: &str, value: &str| {
            let mut args = vec!["config"];
            args.extend_from_slice(scope);
            args.extend([name, value]);
            self.run(Path::new("."), &args).map(|_| ())
        };
        set("gpg.format", &signing.format)?;
        if key.is_empty() {
            let mut args = vec!["config"];
            args.extend_from_slice(scope);
            args.extend(["--unset", "user.signingkey"]);
            // Already unset is fine.
            let _ = self.run(Path::new("."), &args);
        } else {
            set("user.signingkey", key)?;
        }
        set(
            "commit.gpgsign",
            if signing.enabled { "true" } else { "false" },
        )
    }
    /// The name and email for new commits, from the global Git configuration and
    /// files it includes (`scope` as for `signing`).
    pub fn identity(&self, scope: &[&str]) -> Identity {
        let get = |key: &str| {
            let mut args = vec!["config"];
            args.extend_from_slice(scope);
            args.extend(["--includes", "--get", key]);
            self.text(Path::new("."), &args).unwrap_or_default()
        };
        Identity {
            name: get("user.name"),
            email: get("user.email"),
        }
    }
    pub fn set_identity(&self, scope: &[&str], identity: &Identity) -> Result<()> {
        let (name, email) = (identity.name.trim(), identity.email.trim());
        // Git drops these characters, and a name of nothing else is no name.
        let usable = |text: &str| {
            text.len() <= 255
                && !text.chars().any(|c| c.is_control() || "<>".contains(c))
                && text.chars().any(char::is_alphanumeric)
        };
        if !usable(name) {
            return Err(AppError::new("invalid_request", "Enter your name."));
        }
        if !usable(email) || !email.contains('@') || email.contains(char::is_whitespace) {
            return Err(AppError::new("invalid_request", "Enter an email address."));
        }
        for (key, value) in [("user.name", name), ("user.email", email)] {
            let mut args = vec!["config"];
            args.extend_from_slice(scope);
            args.extend([key, value]);
            self.run(Path::new("."), &args)?;
        }
        Ok(())
    }
    /// A remote name must be usable as `refs/remotes/<name>/...`.
    fn check_remote_name(&self, root: &Path, value: &str) -> Result<()> {
        validate_ref(value)?;
        if value.contains('/') {
            return Err(AppError::new(
                "invalid_ref",
                "Remote names cannot contain '/'.",
            ));
        }
        self.run(
            root,
            &["check-ref-format", &format!("refs/remotes/{value}/HEAD")],
        )
        .map(|_| ())
        .map_err(|_| {
            AppError::new(
                "invalid_ref",
                format!("'{value}' is not a valid remote name."),
            )
        })
    }
    fn check_branch(&self, root: &Path, value: &str) -> Result<()> {
        validate_ref(value)?;
        self.run(root, &["check-ref-format", "--branch", value])
            .map(|_| ())
    }
}

/// What a finished Git command wrote, or why it failed.
fn git_output(args: &[&str], result: std::io::Result<Output>) -> Result<Vec<u8>> {
    let output = result.map_err(|e| {
        AppError::new(
            "git_unavailable",
            format!("Unable to run Git: {e}. Install Git or select its executable in Settings."),
        )
    })?;
    let expected_diff_status = output.status.code() == Some(1)
        && (args.contains(&"--no-index") || args.first() == Some(&"check-ignore"));
    if !output.status.success() && !expected_diff_status {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let message = if stderr.trim().is_empty() {
            stdout.trim()
        } else {
            stderr.trim()
        };
        return Err(AppError::new(
            "git_failed",
            if message.is_empty() {
                "Git could not complete this operation."
            } else {
                message
            },
        ));
    }
    Ok(output.stdout)
}

/// A scoped thread's result; its panic continues here.
fn joined<T>(thread: std::thread::ScopedJoinHandle<'_, T>) -> T {
    thread
        .join()
        .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
}
/// The most bytes of a diff or new file that are read and shown.
const PREVIEW_LIMIT: usize = 2_000_000;
fn diff_preview(bytes: &[u8]) -> Diff {
    let binary = bytes.contains(&0)
        || bytes
            .windows(b"Binary files ".len())
            .any(|window| window == b"Binary files ");
    let truncated = bytes.len() > PREVIEW_LIMIT;
    let text = if binary {
        "Binary file — no text preview available.".into()
    } else {
        String::from_utf8_lossy(&bytes[..bytes.len().min(PREVIEW_LIMIT)]).into()
    };
    Diff {
        text,
        binary,
        truncated,
        image: None,
    }
}

/// The remote and `refs/tags/<tag>` refspec for pushing or deleting a tag. The
/// remote must be configured; without one named, origin, else the only remote.
/// Pushing needs the tag locally; deleting on the remote does not.
fn tag_target(
    snapshot: &Snapshot,
    tag: &str,
    remote: Option<&str>,
    must_exist: bool,
) -> Result<(String, String)> {
    validate_ref(tag)?;
    if must_exist
        && !snapshot
            .references
            .iter()
            .any(|reference| reference.name == format!("refs/tags/{tag}"))
    {
        return Err(AppError::new("invalid_ref", "Choose an existing tag."));
    }
    let remote = match remote {
        Some(name) => snapshot.remotes.iter().find(|remote| *remote == name),
        None => snapshot
            .remotes
            .iter()
            .find(|remote| *remote == "origin")
            .or((snapshot.remotes.len() == 1).then(|| &snapshot.remotes[0])),
    }
    .ok_or_else(|| AppError::new("invalid_request", "Select a configured remote."))?;
    Ok((remote.clone(), format!("refs/tags/{tag}")))
}

/// Split an existing `refs/remotes/<remote>/<branch>` into its configured remote
/// and the `refs/heads/<branch>` to delete there. The longest matching remote
/// wins, so a remote named `a/b` is not mistaken for `a`.
fn remote_branch_target(snapshot: &Snapshot, value: &str) -> Result<(String, String)> {
    let invalid = || AppError::new("invalid_ref", "Choose an existing remote branch.");
    if value.ends_with("/HEAD") || !snapshot.references.iter().any(|r| r.name == value) {
        return Err(invalid());
    }
    let remote = snapshot
        .remotes
        .iter()
        .filter(|remote| value.starts_with(&format!("refs/remotes/{remote}/")))
        .max_by_key(|remote| remote.len())
        .ok_or_else(invalid)?;
    let branch = &value[format!("refs/remotes/{remote}/").len()..];
    validate_ref(branch)?;
    validate_ref(remote)?;
    Ok((remote.clone(), format!("refs/heads/{branch}")))
}

/// A remote URL or path: never an option, never empty, no control characters.
fn validate_remote_url(value: &str) -> Result<()> {
    if value.trim().is_empty()
        || value.starts_with('-')
        || value.chars().any(|c| c.is_control() || c == ' ')
    {
        return Err(AppError::new("invalid_request", "Enter the remote's URL."));
    }
    Ok(())
}

/// The Git operation stopped part way, judged by the state files Git leaves.
pub(crate) fn operation_state(git_dir: &Path) -> Option<&'static str> {
    if git_dir.join("MERGE_HEAD").exists() {
        Some("merge")
    } else if git_dir.join("rebase-apply").join("applying").exists() {
        Some("am")
    } else if git_dir.join("rebase-merge").exists() || git_dir.join("rebase-apply").exists() {
        Some("rebase")
    } else if git_dir.join("CHERRY_PICK_HEAD").exists() {
        Some("cherry-pick")
    } else if git_dir.join("REVERT_HEAD").exists() {
        Some("revert")
    } else {
        None
    }
}
/// Hidden references at most, which keeps Git's command line short.
const HIDDEN_LIMIT: usize = 200;

/// `--exclude` options for hidden references, each with the prefix of the option
/// (`--branches`, `--remotes` or `--tags`) it must come before. Git matches them
/// against the names without that prefix, and as patterns, so only a remote's
/// trailing `/*` is let through as one.
fn hidden_exclusions(hidden: &[String]) -> Result<Vec<(&'static str, String)>> {
    let invalid = || AppError::new("invalid_ref", "A hidden branch name is not valid.");
    if hidden.len() > HIDDEN_LIMIT {
        return Err(AppError::new(
            "invalid_request",
            "Too many branches are hidden. Show some of them again.",
        ));
    }
    hidden
        .iter()
        .map(|name| {
            let (prefix, short) = ["refs/heads/", "refs/remotes/", "refs/tags/"]
                .into_iter()
                .find_map(|prefix| Some((prefix, name.strip_prefix(prefix)?)))
                .ok_or_else(invalid)?;
            let plain = short.strip_suffix("/*").filter(|remote| {
                prefix == "refs/remotes/" && !remote.is_empty() && !remote.contains('/')
            });
            let checked = plain.unwrap_or(short);
            validate_ref(checked)?;
            if checked.chars().any(|c| "*?[\\".contains(c)) || checked.contains("..") {
                return Err(invalid());
            }
            Ok((prefix, format!("--exclude={short}")))
        })
        .collect()
}

/// The other local branch a cherry-pick goes to, when it is not the current one.
pub(crate) fn cherry_pick_target<'a>(
    request: &'a Mutation,
    snapshot: &Snapshot,
) -> Option<&'a str> {
    request
        .target
        .as_deref()
        .filter(|target| !target.is_empty() && *target != snapshot.branch)
}

pub(crate) fn validate_ref(value: &str) -> Result<()> {
    if value.is_empty() || value.starts_with('-') || value.chars().any(char::is_control) {
        return Err(AppError::new("invalid_ref", "Invalid reference name"));
    }
    Ok(())
}
pub fn validate_oid(value: &str) -> Result<()> {
    if !matches!(value.len(), 40 | 64) || !value.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::new(
            "invalid_oid",
            "Expected a full commit object ID",
        ));
    }
    Ok(())
}

pub(crate) fn validate_file_path(file: &str) -> Result<()> {
    if file.is_empty()
        || Path::new(file).components().any(|part| {
            matches!(
                part,
                std::path::Component::ParentDir
                    | std::path::Component::RootDir
                    | std::path::Component::Prefix(_)
            )
        })
    {
        return Err(AppError::new(
            "invalid_path",
            "Choose a file inside the repository.",
        ));
    }
    Ok(())
}

fn validate_metadata_file(root: &Path, file: &str) -> Result<()> {
    if std::fs::symlink_metadata(root.join(file))
        .is_ok_and(|meta| !meta.is_file() || meta.file_type().is_symlink())
    {
        return Err(AppError::new(
            "invalid_path",
            format!("{file} must be a regular file."),
        ));
    }
    Ok(())
}

fn validate_submodule_path(root: &Path, path: &str) -> Result<()> {
    validate_file_path(path)?;
    if path.starts_with('-')
        || path.contains('\\')
        || path.chars().any(char::is_control)
        || path
            .split('/')
            .any(|part| part.is_empty() || part == "." || part.eq_ignore_ascii_case(".git"))
    {
        return Err(AppError::new(
            "invalid_path",
            "Choose a submodule folder inside this repository.",
        ));
    }
    let mut parent = root.join(path);
    while !parent.exists() {
        if !parent.pop() {
            return Err(AppError::new("invalid_path", "Invalid submodule folder."));
        }
    }
    if !std::fs::canonicalize(parent)
        .map_err(io_error)?
        .starts_with(root)
    {
        return Err(AppError::new(
            "invalid_path",
            "Choose a submodule folder inside this repository.",
        ));
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub path: String,
    pub original_path: Option<String>,
    pub index: String,
    pub worktree: String,
    /// Lines added and removed; absent for binary, oversized or unreadable files.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub additions: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deletions: Option<u32>,
}
impl FileChange {
    pub fn conflicted(&self) -> bool {
        matches!(
            format!("{}{}", self.index, self.worktree).as_str(),
            "DD" | "AU" | "UD" | "UA" | "DU" | "AA" | "UU"
        )
    }
}
#[derive(Serialize)]
pub struct Reference {
    pub(crate) name: String,
    pub(crate) oid: String,
    current: bool,
    /// When the commit it points to was made (ISO 8601).
    date: Option<String>,
}
#[derive(Serialize)]
pub struct Stash {
    name: String,
    message: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteStatus {
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    /// Whether there are uncommitted changes, new files included.
    pub dirty: bool,
    /// Whether this call fetched successfully.
    pub fetched: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub root: String,
    pub branch: String,
    pub files: Vec<FileChange>,
    pub references: Vec<Reference>,
    pub stashes: Vec<Stash>,
    pub operation: Option<String>,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub remotes: Vec<String>,
    /// Commits no remote branch contains yet, newest first (at most 500).
    pub unpushed: Vec<String>,
    /// The default branch named by a remote's HEAD (origin first), when known.
    pub default_branch: Option<String>,
    /// Up to five recently checked-out local branches, newest first.
    pub recent_branches: Vec<String>,
    /// Each remote's fetch URL, by remote name.
    pub remote_urls: std::collections::BTreeMap<String, String>,
    /// Changed files big enough that GitHub warns about or refuses them, unless
    /// Git LFS stores them.
    pub large_files: Vec<LargeFile>,
    /// A `git bisect` session in progress.
    pub bisect: Option<crate::history_tools::Bisect>,
    /// The last operation GitKitten can undo, while it still applies.
    pub undo: Option<crate::history_tools::UndoInfo>,
}
/// A fixed sequence editor for merge-preserving rewrites: in Git's todo ($1),
/// a `pick` whose abbreviated ID starts one of the full IDs in
/// `$GITKITTEN_REBASE_CHANGES` (pairs of ID and verb) gets that verb.
/// The most commits one interactive rebase may plan; `src/menus.ts` has the same limit.
const MAX_REWRITE: usize = 500;
const MERGE_TODO_EDITOR: &str = r#"f() { awk -v changes="$GITKITTEN_REBASE_CHANGES" 'BEGIN { n = split(changes, item, " "); for (i = 1; i < n; i += 2) verb[item[i]] = item[i + 1] } $1 == "pick" { for (oid in verb) if (index(oid, $2) == 1) { $1 = verb[oid]; break } } { print }' "$1" > "$1.gitkitten" && mv "$1.gitkitten" "$1"; }; f"#;
/// GitHub warns about files over 50 MB and rejects pushes with files over 100 MB.
pub const LARGE_FILE_WARNING: u64 = 50 * 1024 * 1024;
#[derive(Debug, Serialize)]
pub struct LargeFile {
    pub path: String,
    pub size: u64,
}
/// One line of an interactive rebase: what to do with which commit.
#[derive(Debug, Deserialize, Clone)]
pub struct RebaseStep {
    pub action: String,
    pub oid: String,
}
#[derive(Debug, Serialize)]
pub struct Commit {
    pub oid: String,
    pub parents: Vec<String>,
    pub author: String,
    pub email: String,
    pub date: String,
    pub subject: String,
}
#[derive(Serialize)]
pub struct StashDetails {
    pub oid: String,
    pub message: String,
    pub files: Vec<FileChange>,
}
#[derive(Serialize)]
pub struct CommitDetails {
    pub message: String,
    pub files: Vec<FileChange>,
}
/// Limits on a history search: an author, matched literally against name and email,
/// and dates written YYYY-MM-DD, both days included.
#[derive(Deserialize, Default)]
pub struct HistoryFilter {
    pub author: Option<String>,
    pub since: Option<String>,
    pub until: Option<String>,
}
impl HistoryFilter {
    fn arguments(&self) -> Result<Vec<String>> {
        let invalid = |what: &str| AppError::new("invalid_request", format!("Invalid {what}."));
        let mut args = vec![];
        if let Some(author) = self.author.as_deref().map(str::trim) {
            if author.is_empty() || author.len() > 200 || author.chars().any(char::is_control) {
                return Err(invalid("author"));
            }
            args.push(format!("--author={author}"));
        }
        let date = |value: &str| {
            let bytes = value.as_bytes();
            bytes.len() == 10
                && bytes.iter().enumerate().all(|(i, b)| {
                    if i == 4 || i == 7 {
                        *b == b'-'
                    } else {
                        b.is_ascii_digit()
                    }
                })
        };
        if let Some(since) = &self.since {
            if !date(since) {
                return Err(invalid("date"));
            }
            args.push(format!("--since={since} 00:00:00"));
        }
        if let Some(until) = &self.until {
            if !date(until) {
                return Err(invalid("date"));
            }
            args.push(format!("--until={until} 23:59:59"));
        }
        Ok(args)
    }
}
#[derive(Serialize, Debug, PartialEq)]
pub struct Signature {
    /// good, untrusted, expired, revoked, bad or unknown (could not be checked here).
    pub state: &'static str,
    pub signer: Option<String>,
    pub key: Option<String>,
}
/// A commit object carries its signature in a `gpgsig` header, before the message.
fn signed_object(object: &[u8]) -> bool {
    object
        .split(|byte| *byte == b'\n')
        .take_while(|line| !line.is_empty())
        .any(|line| line.starts_with(b"gpgsig ") || line.starts_with(b"gpgsig-sha256 "))
}
fn signature_from(checked: &str) -> Signature {
    let mut fields = checked.split('\0');
    let state = match fields.next().unwrap_or("").trim() {
        "G" => "good",
        "U" => "untrusted",
        "X" | "Y" => "expired",
        "R" => "revoked",
        "B" => "bad",
        _ => "unknown",
    };
    let mut field = || {
        fields
            .next()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(String::from)
    };
    let signer = field();
    let key = field();
    Signature { state, signer, key }
}
#[derive(Serialize)]
pub struct Diff {
    pub text: String,
    pub binary: bool,
    pub truncated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<crate::image_preview::ImageComparison>,
}
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Mutation {
    pub action: String,
    pub value: Option<String>,
    #[serde(default)]
    pub paths: Vec<String>,
    #[serde(default)]
    pub force: bool,
    /// Hunks to leave out of a `commit_selected`, keyed by file.
    #[serde(default)]
    pub hunks: Vec<crate::selected_commit::HunkExclusion>,
    /// For `conflict_resolve`: the file contents the editor loaded.
    #[serde(default)]
    pub expected: Option<String>,
    /// For `branch_create` and `tag_create`: the commit to start from instead of HEAD.
    /// For `cherry_pick` and `cherry_pick_many`: where to create `target` as a new branch.
    /// For `file_restore`: the commit whose version to bring back. For `branch_delete`
    /// and `remote_branch_delete`: delete only while the branch is at this commit.
    #[serde(default)]
    pub base: Option<String>,
    /// How to preserve local changes during checkout.
    #[serde(default)]
    pub changes: Option<String>,
    /// For `branch_rename`: the branch's new name. For `cherry_pick` and
    /// `cherry_pick_many`: the local branch to switch to and pick onto, which is
    /// created at `base` when that is given.
    #[serde(default)]
    pub target: Option<String>,
    /// For `commit_selected`: replace the tip named by `base` instead.
    #[serde(default)]
    pub amend: bool,
    /// For `commit_selected`: leave out the pre-commit and commit-msg hooks.
    #[serde(default, rename = "skipHooks")]
    pub skip_hooks: bool,
    /// For `commit_selected`: add a `Signed-off-by` trailer.
    #[serde(default, rename = "signOff")]
    pub sign_off: bool,
    /// For `push`: tags created in the app to push along with the branch.
    #[serde(default)]
    pub tags: Vec<String>,
    /// For `rebase_interactive`: the branch's commits after `base`, oldest
    /// first, each with pick, squash, fixup or drop.
    #[serde(default)]
    pub plan: Vec<RebaseStep>,
    /// For `cherry_pick_many`: full commit IDs, oldest first.
    #[serde(default)]
    pub oids: Vec<String>,
    /// For `branches_delete`: local branches and the commits they were listed at.
    #[serde(default)]
    pub branches: Vec<crate::branch_cleanup::BranchTip>,
}

/// Untracked files counted per refresh, and the largest one read, keep refreshes cheap.
const NEW_FILE_COUNT_LIMIT: usize = 500;
const NEW_FILE_SIZE_LIMIT: u64 = 1024 * 1024;

fn count_lines(path: &Path) -> Option<u32> {
    let metadata = std::fs::symlink_metadata(path).ok()?;
    if !metadata.is_file() || metadata.len() > NEW_FILE_SIZE_LIMIT {
        return None;
    }
    let bytes = std::fs::read(path).ok()?;
    if bytes.contains(&0) {
        return None;
    }
    let newlines = bytes.iter().filter(|b| **b == b'\n').count();
    let unterminated = usize::from(bytes.last().is_some_and(|b| *b != b'\n'));
    u32::try_from(newlines + unterminated).ok()
}

/// Parses `--numstat -z` output into path → (added, removed); binary files map to None.
fn parse_numstat(bytes: &[u8]) -> HashMap<String, Option<(u32, u32)>> {
    let mut stats = HashMap::new();
    let mut fields = bytes.split(|b| *b == 0);
    while let Some(record) = fields.next() {
        let mut parts = record.splitn(3, |b| *b == b'\t');
        let (Some(added), Some(removed), Some(path)) = (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        // A rename has an empty path followed by the old and new paths.
        let path = if path.is_empty() {
            fields.next();
            match fields.next() {
                Some(path) => path,
                None => break,
            }
        } else {
            path
        };
        let count = |value: &[u8]| std::str::from_utf8(value).ok()?.parse::<u32>().ok();
        stats.insert(paths::from_bytes(path), count(added).zip(count(removed)));
    }
    stats
}

fn apply_line_stats(files: &mut [FileChange], stats: &HashMap<String, Option<(u32, u32)>>) {
    for file in files {
        if let Some(Some((added, removed))) = stats.get(&file.path) {
            file.additions = Some(*added);
            file.deletions = Some(*removed);
        }
    }
}

fn parse_status(bytes: &[u8]) -> Vec<FileChange> {
    let mut entries = bytes.split(|b| *b == 0);
    let mut result = vec![];
    while let Some(entry) = entries.next() {
        if entry.len() < 4 {
            continue;
        }
        let rename = matches!(entry[0], b'R' | b'C') || matches!(entry[1], b'R' | b'C');
        let original_path = if rename {
            entries.next().map(paths::from_bytes)
        } else {
            None
        };
        result.push(FileChange {
            path: paths::from_bytes(&entry[3..]),
            original_path,
            index: (entry[0] as char).to_string(),
            worktree: (entry[1] as char).to_string(),
            additions: None,
            deletions: None,
        });
    }
    result
}
#[derive(Debug, Serialize)]
pub struct BlameCommit {
    author: String,
    /// When the commit was made, in seconds since the Unix epoch.
    time: i64,
    summary: String,
    /// Where the file was before this commit; none when the commit added it.
    previous: Option<BlameVersion>,
}
#[derive(Debug, Serialize)]
pub struct BlameVersion {
    oid: String,
    file: String,
}
#[derive(Debug, Serialize)]
pub struct BlameLine {
    oid: String,
    text: String,
}
/// Two branches compared: commits only `head` has (ahead), commits only
/// `base` has (behind), and the files `head` changed since the merge base.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Comparison {
    pub base: String,
    pub head: String,
    pub merge_base: Option<String>,
    /// The commit the files are compared from: the merge base, or `base` itself.
    pub from: Option<String>,
    /// The files are the working files rather than `head`'s.
    pub working: bool,
    pub ahead: Vec<Commit>,
    pub behind: Vec<Commit>,
    pub files: Vec<FileChange>,
}
/// A repository's other working folders: linked worktrees, submodules and LFS.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Linked {
    pub worktrees: Vec<Worktree>,
    pub submodules: Vec<Submodule>,
    pub lfs: Lfs,
}
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Worktree {
    pub path: String,
    pub head: Option<String>,
    /// Checked-out branch, without `refs/heads/`; none when detached.
    pub branch: Option<String>,
    /// The repository's main working tree, which cannot be removed.
    pub main: bool,
    /// The working tree GitKitten has open.
    pub current: bool,
    pub locked: bool,
    /// Its folder is gone; `git worktree prune` would forget it.
    pub prunable: bool,
}
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Submodule {
    pub path: String,
    pub oid: String,
    /// `ready`, `uninitialized`, `changed` (checked out at another commit) or `conflict`.
    pub state: String,
}
#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Lfs {
    /// Whether the `git lfs` extension is installed.
    pub installed: bool,
    /// Whether `.gitattributes` routes any files through LFS.
    pub used: bool,
    pub tracking: String,
}
/// How Git signs new commits, from the user's global Git configuration.
/// A repository that was cloned or initialized.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Created {
    pub path: String,
    /// Why some submodules could not be downloaded.
    pub submodule_error: Option<String>,
}
/// Remove a cancelled clone from a folder that was missing or empty before it.
fn remove_clone(target: &Path, existed: bool) {
    // Windows can hold on to files for a moment after their process stops.
    for _ in 0..20 {
        let removed = if existed {
            std::fs::read_dir(target).and_then(|entries| {
                for entry in entries {
                    let entry = entry?;
                    if entry.file_type()?.is_dir() {
                        std::fs::remove_dir_all(entry.path())?;
                    } else {
                        std::fs::remove_file(entry.path())?;
                    }
                }
                Ok(())
            })
        } else {
            std::fs::remove_dir_all(target)
        };
        if removed.is_ok() || !target.exists() {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}
/// Who new commits are by.
#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct Identity {
    pub name: String,
    pub email: String,
}
#[derive(Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Signing {
    pub enabled: bool,
    /// `openpgp` (GPG), `ssh` or `x509`.
    pub format: String,
    /// `user.signingkey`: a GPG key ID, or an SSH public key or its file.
    pub key: String,
}
pub const SIGNING_FORMATS: [&str; 3] = ["openpgp", "ssh", "x509"];

/// Commits that only reformatted files, which blame looks past.
const IGNORE_REVS: &str = ".git-blame-ignore-revs";

#[derive(Debug, Serialize)]
pub struct Blame {
    /// Whether the commits in the repository's `.git-blame-ignore-revs` were passed over.
    ignoring: bool,
    lines: Vec<BlameLine>,
    commits: std::collections::HashMap<String, BlameCommit>,
}

/// Parse `git blame --porcelain`: each line starts with "<oid> <orig> <final>",
/// the first mention of a commit adds its fields, and a leading tab carries the text.
fn parse_blame(text: &str) -> Blame {
    const MAX_LINES: usize = 20_000;
    let mut blame = Blame {
        ignoring: false,
        lines: vec![],
        commits: std::collections::HashMap::new(),
    };
    let mut oid = String::new();
    for line in text.lines() {
        if let Some(content) = line.strip_prefix('\t') {
            if blame.lines.len() == MAX_LINES {
                break;
            }
            blame.lines.push(BlameLine {
                oid: oid.clone(),
                text: content.to_owned(),
            });
            continue;
        }
        let (key, value) = line.split_once(' ').unwrap_or((line, ""));
        if key.len() == 40 && key.bytes().all(|b| b.is_ascii_hexdigit()) {
            oid = key.to_owned();
            blame.commits.entry(oid.clone()).or_insert(BlameCommit {
                author: String::new(),
                time: 0,
                summary: String::new(),
                previous: None,
            });
            continue;
        }
        if let Some(commit) = blame.commits.get_mut(&oid) {
            match key {
                "author" => commit.author = value.to_owned(),
                "author-time" => commit.time = value.parse().unwrap_or(0),
                "summary" => commit.summary = value.to_owned(),
                // A name Git had to quote, or that is not UTF-8, cannot be followed.
                "previous" => {
                    commit.previous = value
                        .split_once(' ')
                        .filter(|(_, file)| !file.starts_with('"') && !file.contains('\u{FFFD}'))
                        .map(|(oid, file)| BlameVersion {
                            oid: oid.to_owned(),
                            file: file.to_owned(),
                        })
                }
                _ => {}
            }
        }
    }
    blame
}

/// Read `git worktree list --porcelain`: blocks of `key value` lines.
fn parse_worktrees(text: &str) -> Vec<Worktree> {
    let mut worktrees: Vec<Worktree> = Vec::new();
    for line in text.lines() {
        let (key, rest) = line.split_once(' ').unwrap_or((line, ""));
        if key == "worktree" {
            worktrees.push(Worktree {
                path: rest.to_owned(),
                head: None,
                branch: None,
                main: worktrees.is_empty(),
                current: false,
                locked: false,
                prunable: false,
            });
            continue;
        }
        let Some(worktree) = worktrees.last_mut() else {
            continue;
        };
        match key {
            "HEAD" => worktree.head = Some(rest.to_owned()),
            "branch" => {
                worktree.branch = Some(rest.trim_start_matches("refs/heads/").to_owned());
            }
            "locked" => worktree.locked = true,
            "prunable" => worktree.prunable = true,
            _ => {}
        }
    }
    worktrees
}
/// Read `git submodule status`: a state character, the commit, the path and
/// an optional `(description)`.
fn parse_submodules(text: &str) -> Vec<Submodule> {
    text.lines()
        .filter_map(|line| {
            let state = match line.chars().next()? {
                '-' => "uninitialized",
                '+' => "changed",
                'U' => "conflict",
                _ => "ready",
            };
            let (oid, rest) = line.get(1..)?.split_once(' ')?;
            let path = match rest.rfind(" (") {
                Some(at) if rest.ends_with(')') => &rest[..at],
                _ => rest,
            };
            Some(Submodule {
                path: path.to_owned(),
                oid: oid.to_owned(),
                state: state.to_owned(),
            })
        })
        .collect()
}
fn parse_history(bytes: &[u8]) -> Vec<Commit> {
    let fields: Vec<_> = bytes.split(|b| *b == 0).collect();
    fields
        .chunks(6)
        .filter(|f| f.len() == 6 && !f[0].is_empty())
        .map(|f| {
            let field = |i: usize| String::from_utf8_lossy(f[i]).to_string();
            Commit {
                oid: field(0),
                parents: field(1).split_whitespace().map(str::to_owned).collect(),
                author: field(2),
                email: field(3),
                date: field(4),
                subject: field(5),
            }
        })
        .collect()
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    #[test]
    fn merge_preview_preserves_dirty_index_worktree_and_refs() {
        for (file, clean) in [("dog", true), ("cat", false)] {
            let (dir, git, _, _) = diverged(file);
            let root = dir.path();
            let path = root.to_str().unwrap();
            std::fs::write(root.join("cat"), "staged local text").unwrap();
            git.run(root, &["add", "cat"]).unwrap();
            std::fs::write(root.join("cat"), "unstaged local text").unwrap();
            let index = std::fs::read(root.join(".git/index")).unwrap();
            let refs = git.text(root, &["show-ref"]).unwrap();
            let head = git.text(root, &["rev-parse", "HEAD"]).unwrap();
            let preview = git.merge_preflight(path, "refs/heads/feature").unwrap();
            assert_eq!(preview.clean, clean);
            assert_eq!(preview.head, head);
            assert_eq!(preview.files, if clean { vec![] } else { vec!["cat"] });
            assert_eq!(preview.count, usize::from(!clean));
            assert_eq!(std::fs::read(root.join(".git/index")).unwrap(), index);
            assert_eq!(
                std::fs::read_to_string(root.join("cat")).unwrap(),
                "unstaged local text"
            );
            assert_eq!(git.text(root, &["show-ref"]).unwrap(), refs);
            assert_eq!(git.text(root, &["rev-parse", "HEAD"]).unwrap(), head);
            assert!(!root.join(".git/MERGE_HEAD").exists());
            assert!(git.merge_preflight(path, "feature").is_err());
            assert!(git.merge_preflight(path, "--help").is_err());
        }
    }
    #[test]
    fn file_history_follows_literal_names_across_renames_on_selected_branch() {
        let (dir, git) = repo();
        let root = dir.path();
        let path = root.to_str().unwrap();
        std::fs::write(root.join("old[1].ts"), "const cat = 1;\n").unwrap();
        git.run(root, &["add", "."]).unwrap();
        git.run(root, &["commit", "-m", "original"]).unwrap();
        git.run(root, &["mv", "old[1].ts", "middle.ts"]).unwrap();
        git.run(root, &["commit", "-m", "first rename"]).unwrap();
        git.run(root, &["mv", "middle.ts", "new[2].ts"]).unwrap();
        git.run(root, &["commit", "-m", "second rename"]).unwrap();
        git.run(root, &["checkout", "-b", "other"]).unwrap();
        std::fs::write(root.join("new[2].ts"), "const cat = 2;\n").unwrap();
        git.run(root, &["commit", "-am", "other branch change"])
            .unwrap();
        let history = git
            .history(path, 100, Some("refs/heads/main"), Some("new[2].ts"))
            .unwrap();
        assert_eq!(
            history
                .iter()
                .map(|c| c.subject.as_str())
                .collect::<Vec<_>>(),
            vec!["second rename", "first rename", "original"]
        );
        assert_eq!(
            git.history(path, 2, None, Some("new[2].ts")).unwrap().len(),
            2
        );
        assert!(git
            .history(path, 100, None, Some("new?.ts"))
            .unwrap()
            .is_empty());
    }
    #[test]
    fn signatures_are_found_without_checking_unsigned_commits() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        git.run(dir.path(), &["commit", "--allow-empty", "-m", "plain"])
            .unwrap();
        let plain = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        assert_eq!(git.signature(path, &plain).unwrap(), None);
        // A commit with a signature that cannot be right.
        let tree = git.text(dir.path(), &["rev-parse", "HEAD^{tree}"]).unwrap();
        let object = format!(
            "tree {tree}\nauthor A <a@example.com> 0 +0000\ncommitter A <a@example.com> 0 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n nonsense\n -----END PGP SIGNATURE-----\n\nsigned\n"
        );
        let signed = String::from_utf8(
            git.run_with_input(
                dir.path(),
                &["hash-object", "-t", "commit", "-w", "--stdin"],
                object.as_bytes(),
            )
            .unwrap(),
        )
        .unwrap();
        let found = git.signature(path, signed.trim()).unwrap().unwrap();
        assert!(["bad", "unknown"].contains(&found.state), "{found:?}");
        assert!(git.signature(path, "not-an-id").is_err());
        assert_eq!(
            signature_from("G\0Kitten <k@example.com>\0ABC123"),
            Signature {
                state: "good",
                signer: Some("Kitten <k@example.com>".into()),
                key: Some("ABC123".into()),
            }
        );
        assert_eq!(signature_from("").state, "unknown");
    }

    #[test]
    fn hidden_branches_leave_the_history_but_head_stays() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let commit = |message: &str| {
            git.run(dir.path(), &["commit", "--allow-empty", "-m", message])
                .unwrap()
        };
        commit("root");
        git.run(dir.path(), &["checkout", "-b", "feat/a"]).unwrap();
        commit("A");
        git.run(dir.path(), &["checkout", "main"]).unwrap();
        git.run(
            dir.path(),
            &["update-ref", "refs/remotes/origin/b", "feat/a"],
        )
        .unwrap();
        let subjects = |hidden: &[&str]| {
            let hidden: Vec<String> = hidden.iter().map(|name| name.to_string()).collect();
            git.history_hiding(path, 100, None, None, &hidden)
                .unwrap()
                .into_iter()
                .map(|commit| commit.subject)
                .collect::<Vec<_>>()
        };
        assert_eq!(subjects(&[]), ["A", "root"]);
        // Still reached through the remote branch.
        assert_eq!(subjects(&["refs/heads/feat/a"]), ["A", "root"]);
        assert_eq!(
            subjects(&["refs/heads/feat/a", "refs/remotes/origin/*"]),
            ["root"]
        );
        assert_eq!(subjects(&["refs/heads/main"]), ["A", "root"]);
        for invalid in [
            "feat/a",
            "refs/heads/*",
            "refs/heads/-x",
            "refs/remotes/a/b/*",
        ] {
            assert!(git
                .history_hiding(path, 100, None, None, &[invalid.to_string()])
                .is_err());
        }
    }

    /// A service whose discards go to a temporary folder, not the system Trash.
    pub(crate) fn test_service() -> GitService {
        let git = GitService::new("git".into());
        let trash = std::env::temp_dir().join(format!("gitkitten-trash-{}", std::process::id()));
        std::fs::create_dir_all(&trash).unwrap();
        *git.trash_dir.lock().unwrap() = Some(trash);
        git
    }
    fn repo() -> (tempfile::TempDir, GitService) {
        let dir = tempfile::tempdir().unwrap();
        let git = test_service();
        git.run(dir.path(), &["init", "-b", "main"]).unwrap();
        git.run(dir.path(), &["config", "core.autocrlf", "false"])
            .unwrap();
        git.run(dir.path(), &["config", "user.name", "Test User"])
            .unwrap();
        git.run(dir.path(), &["config", "user.email", "test@example.com"])
            .unwrap();
        (dir, git)
    }
    fn request(action: &str, value: Option<&str>, paths: &[&str]) -> Mutation {
        Mutation {
            action: action.into(),
            value: value.map(str::to_owned),
            paths: paths.iter().map(|p| p.to_string()).collect(),
            force: false,
            hunks: vec![],
            expected: None,
            base: None,
            changes: None,
            target: None,
            amend: false,
            tags: vec![],
            plan: vec![],
            ..Default::default()
        }
    }
    #[test]
    fn display_diff_options_do_not_mutate_files_or_the_index() {
        let (dir, git) = repo();
        let root = dir.path();
        let path = root.to_str().unwrap();
        let before = (0..50).map(|i| format!("line {i}\n")).collect::<String>();
        std::fs::write(root.join("cat"), &before).unwrap();
        git.run(root, &["add", "."]).unwrap();
        git.run(root, &["commit", "-m", "base"]).unwrap();
        let after = before.replace("line 25", "line   25");
        std::fs::write(root.join("cat"), &after).unwrap();
        assert!(!git
            .diff(path, "cat", "working", None)
            .unwrap()
            .text
            .contains(" line 0\n"));
        assert!(git
            .diff_options(path, "cat", "working", None, 100_000, false)
            .unwrap()
            .text
            .contains(" line 0\n"));
        assert!(git
            .diff_options(path, "cat", "working", None, 3, true)
            .unwrap()
            .text
            .is_empty());
        assert_eq!(
            git.text(root, &["show", ":cat"]).unwrap(),
            before.trim_end()
        );
        assert_eq!(std::fs::read_to_string(root.join("cat")).unwrap(), after);
    }

    #[test]
    fn manages_lfs_rules_locally_and_validates_patterns() {
        let (dir, git) = repo();
        let root = dir.path();
        let path = root.to_str().unwrap();
        if git.run(root, &["lfs", "version"]).is_err() {
            return;
        }
        git.mutate(path, request("lfs_install", None, &[])).unwrap();
        assert!(!git
            .text(root, &["config", "--local", "--get", "filter.lfs.process"])
            .unwrap()
            .is_empty());
        for pattern in ["--force", "", "bad\npattern", "../outside/*.psd", ".git/*"] {
            assert!(git
                .mutate(path, request("lfs_track", Some(pattern), &[]))
                .is_err());
        }
        git.mutate(path, request("lfs_track", Some("*.psd"), &[]))
            .unwrap();
        assert!(git.linked(path).unwrap().lfs.tracking.contains("*.psd"));
        git.mutate(path, request("lfs_untrack", Some("*.psd"), &[]))
            .unwrap();
        assert!(!git.linked(path).unwrap().lfs.used);
    }

    #[test]
    fn submodule_management_rejects_escaping_paths_and_keeps_dirty_checkouts() {
        let (dir, git) = repo();
        let (module, module_git) = repo();
        let root = dir.path();
        let path = root.to_str().unwrap();
        std::fs::write(module.path().join("cat"), "base\n").unwrap();
        module_git.run(module.path(), &["add", "."]).unwrap();
        module_git
            .run(module.path(), &["commit", "-m", "base"])
            .unwrap();
        git.run(root, &["config", "protocol.file.allow", "always"])
            .unwrap();
        // Pass this configuration to Git's submodule child processes too.
        #[cfg(windows)]
        {
            let wrapper = root.join("git-local.cmd");
            std::fs::write(&wrapper, "@git -c protocol.file.allow=always %*\r\n").unwrap();
            *git.executable.lock().unwrap() = wrapper.to_string_lossy().into_owned();
        }
        for folder in [
            "../escape",
            ".git/modules/evil",
            "-option",
            "nested/../../outside",
        ] {
            let mut add = request("submodule_add", Some(module.path().to_str().unwrap()), &[]);
            add.target = Some(folder.into());
            assert!(git.mutate(path, add).is_err());
        }
        // Git disallows local transports in child processes unless explicitly
        // configured. The command below creates the same disposable fixture.
        #[cfg(windows)]
        {
            let mut add = request("submodule_add", Some(module.path().to_str().unwrap()), &[]);
            add.target = Some("vendor/library".into());
            git.mutate(path, add).unwrap();
        }
        #[cfg(not(windows))]
        git.run(
            root,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "add",
                "--",
                module.path().to_str().unwrap(),
                "vendor/library",
            ],
        )
        .unwrap();
        git.run(root, &["add", ".gitmodules", "vendor/library"])
            .unwrap();
        git.run(root, &["commit", "-m", "module"]).unwrap();
        std::fs::write(root.join("vendor/library/cat"), "local work\n").unwrap();
        assert!(git
            .mutate(
                path,
                request("submodule_remove", Some("vendor/library"), &[])
            )
            .is_err());
        assert_eq!(
            std::fs::read_to_string(root.join("vendor/library/cat")).unwrap(),
            "local work\n"
        );
        git.run(
            &root.join("vendor/library"),
            &["restore", "--worktree", "--", "cat"],
        )
        .unwrap();
        assert!(git
            .text(&root.join("vendor/library"), &["status", "--porcelain"])
            .unwrap()
            .is_empty());
        git.mutate(
            path,
            request("submodule_remove", Some("vendor/library"), &[]),
        )
        .unwrap();
        assert!(git.linked(path).unwrap().submodules.is_empty());
        assert!(root.join(".git/modules/vendor/library").exists());
    }
    #[test]
    fn switching_with_changes_preserves_tracked_staged_and_untracked_work() {
        for mode in ["stash", "move"] {
            let (dir, git) = repo();
            let root = dir.path();
            let path = root.to_str().unwrap();
            std::fs::write(root.join("cat"), "base\n").unwrap();
            git.run(root, &["add", "."]).unwrap();
            git.run(root, &["commit", "-m", "base"]).unwrap();
            git.run(root, &["branch", "feature"]).unwrap();
            std::fs::write(root.join("cat"), "staged\n").unwrap();
            git.run(root, &["add", "cat"]).unwrap();
            std::fs::write(root.join("cat"), "working\n").unwrap();
            std::fs::write(root.join("new"), "untracked\n").unwrap();
            let mut switch = request("checkout", Some("feature"), &[]);
            switch.changes = Some(mode.into());
            git.mutate(path, switch).unwrap();
            assert_eq!(git.snapshot(path).unwrap().branch, "feature");
            if mode == "stash" {
                assert!(git.snapshot(path).unwrap().files.is_empty());
                assert!(git.snapshot(path).unwrap().stashes[0]
                    .message
                    .contains("main"));
                git.run(root, &["switch", "main"]).unwrap();
                git.run(root, &["stash", "pop", "--index"]).unwrap();
            } else {
                assert!(git.snapshot(path).unwrap().stashes.is_empty());
            }
            assert_eq!(
                std::fs::read_to_string(root.join("cat")).unwrap(),
                "working\n"
            );
            assert_eq!(git.text(root, &["show", ":cat"]).unwrap(), "staged");
            assert_eq!(
                std::fs::read_to_string(root.join("new")).unwrap(),
                "untracked\n"
            );
        }
    }

    #[test]
    fn failed_switch_keeps_a_recovery_stash() {
        let (dir, git) = repo();
        let root = dir.path();
        let path = root.to_str().unwrap();
        std::fs::write(root.join("cat"), "base\n").unwrap();
        git.run(root, &["add", "."]).unwrap();
        git.run(root, &["commit", "-m", "base"]).unwrap();
        std::fs::write(root.join("cat"), "working\n").unwrap();
        let mut switch = request("checkout", Some("missing-branch"), &[]);
        switch.changes = Some("move".into());
        assert_eq!(git.mutate(path, switch).unwrap_err().code, "switch_failed");
        assert_eq!(git.snapshot(path).unwrap().branch, "main");
        git.run(root, &["stash", "pop"]).unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("cat")).unwrap(),
            "working\n"
        );
    }

    #[test]
    fn moving_conflicting_changes_retains_the_stash() {
        let (dir, git) = repo();
        let root = dir.path();
        let path = root.to_str().unwrap();
        std::fs::write(root.join("cat"), "base\n").unwrap();
        git.run(root, &["add", "."]).unwrap();
        git.run(root, &["commit", "-m", "base"]).unwrap();
        git.run(root, &["switch", "-c", "feature"]).unwrap();
        std::fs::write(root.join("cat"), "feature\n").unwrap();
        git.run(root, &["commit", "-am", "feature"]).unwrap();
        git.run(root, &["switch", "main"]).unwrap();
        std::fs::write(root.join("cat"), "local\n").unwrap();
        let mut switch = request("checkout", Some("feature"), &[]);
        switch.changes = Some("move".into());
        assert_eq!(
            git.mutate(path, switch).unwrap_err().code,
            "changes_conflict"
        );
        let snapshot = git.snapshot(path).unwrap();
        assert_eq!(snapshot.branch, "feature");
        assert_eq!(snapshot.stashes.len(), 1);
        assert!(snapshot.files.iter().any(|file| file.conflicted()));
    }

    #[test]
    fn file_menus_discard_and_ignore_literal_files() {
        let (dir, git) = repo();
        let root = dir.path();
        let path = root.to_str().unwrap();
        std::fs::write(root.join("cat.txt"), "base\n").unwrap();
        git.run(root, &["add", "."]).unwrap();
        git.run(root, &["commit", "-m", "base"]).unwrap();
        std::fs::write(root.join("cat.txt"), "staged\n").unwrap();
        git.run(root, &["add", "."]).unwrap();
        std::fs::write(root.join("cat.txt"), "working\n").unwrap();
        git.mutate(path, request("discard_file", None, &["cat.txt"]))
            .unwrap();
        assert!(git.snapshot(path).unwrap().files.is_empty());
        assert_eq!(
            std::fs::read_to_string(root.join("cat.txt")).unwrap(),
            "base\n"
        );
        std::fs::write(root.join("new [cat].txt"), "new\n").unwrap();
        git.mutate(path, request("ignore_file", None, &["new [cat].txt"]))
            .unwrap();
        git.run(root, &["check-ignore", "--", "new [cat].txt"])
            .unwrap();
        assert!(root.join("new [cat].txt").exists());
        std::fs::write(root.join("delete.txt"), "new\n").unwrap();
        git.mutate(path, request("discard_file", None, &["delete.txt"]))
            .unwrap();
        assert!(!root.join("delete.txt").exists());
        let vscode = crate::file_actions::Editor {
            kind: "vscode".into(),
            path: String::new(),
        };
        let open = |file: &str, action: &str, editor: &crate::file_actions::Editor| {
            crate::file_actions::open_file(&git, path, file, action, editor, None)
        };
        assert!(open("../outside", "open", &vscode).is_err());
        assert!(open(".git/config", "open", &vscode).is_err());
        // A custom editor must be a real program; nothing is run otherwise.
        std::fs::write(root.join("note.txt"), "hi\n").unwrap();
        for program in ["", "relative-editor", "/no/such/editor"] {
            let custom = crate::file_actions::Editor {
                kind: "custom".into(),
                path: program.into(),
            };
            assert_eq!(
                open("note.txt", "editor", &custom).unwrap_err().code,
                "editor_missing"
            );
        }
        let unknown = crate::file_actions::Editor {
            kind: "notepad --evil".into(),
            path: String::new(),
        };
        assert!(open("note.txt", "editor", &unknown).is_err());
    }

    #[test]
    fn stash_preview_includes_tracked_untracked_binary_and_image_changes() {
        let (dir, git) = repo();
        let root = dir.path();
        let path = root.to_str().unwrap();
        std::fs::write(root.join("cat.txt"), "base\n").unwrap();
        std::fs::write(root.join("gone.txt"), "gone\n").unwrap();
        git.run(root, &["add", "."]).unwrap();
        git.run(root, &["commit", "-m", "base"]).unwrap();
        std::fs::write(root.join("cat.txt"), "saved\n").unwrap();
        std::fs::remove_file(root.join("gone.txt")).unwrap();
        std::fs::write(root.join("new [cat].txt"), "untracked\n").unwrap();
        std::fs::write(root.join("binary.dat"), [0, 1, 2, 0]).unwrap();
        std::fs::write(
            root.join("dot.svg"),
            "<svg xmlns=\"http://www.w3.org/2000/svg\"/>",
        )
        .unwrap();
        git.mutate(path, request("stash_save", Some("Preview"), &[]))
            .unwrap();
        let preview = git.stash_details(path, "stash@{0}").unwrap();
        assert_eq!(preview.files.len(), 5);
        assert!(preview
            .files
            .iter()
            .any(|file| file.path == "gone.txt" && file.index == "D"));
        assert!(git
            .diff(path, "cat.txt", "stash", Some(&preview.oid))
            .unwrap()
            .text
            .contains("+saved"));
        assert!(git
            .diff(path, "new [cat].txt", "stash", Some(&preview.oid))
            .unwrap()
            .text
            .contains("+untracked"));
        assert!(git
            .diff(path, "gone.txt", "stash", Some(&preview.oid))
            .unwrap()
            .text
            .contains("-gone"));
        assert!(
            git.diff(path, "binary.dat", "stash", Some(&preview.oid))
                .unwrap()
                .binary
        );
        let image = git
            .diff(path, "dot.svg", "stash", Some(&preview.oid))
            .unwrap()
            .image
            .unwrap();
        assert!(image.before.is_none());
        assert!(image
            .after
            .unwrap()
            .starts_with("data:image/svg+xml;base64,"));
        assert!(git.snapshot(path).unwrap().files.is_empty());
        assert_eq!(
            std::fs::read_to_string(root.join("cat.txt")).unwrap(),
            "base\n"
        );
        assert!(!root.join("new [cat].txt").exists());
        assert!(git.stash_details(path, "--all").is_err());
    }

    #[test]
    fn stash_actions_reject_a_different_stash_after_the_list_moves() {
        let (dir, git) = repo();
        let root = dir.path();
        let path = root.to_str().unwrap();
        std::fs::write(root.join("cat"), "base\n").unwrap();
        git.run(root, &["add", "."]).unwrap();
        git.run(root, &["commit", "-m", "base"]).unwrap();
        std::fs::write(root.join("cat"), "first\n").unwrap();
        git.mutate(path, request("stash_save", Some("First"), &[]))
            .unwrap();
        let preview = git.stash_details(path, "stash@{0}").unwrap();
        std::fs::write(root.join("cat"), "second\n").unwrap();
        git.mutate(path, request("stash_save", Some("Second"), &[]))
            .unwrap();
        for action in ["stash_pop", "stash_drop", "stash_apply"] {
            let mut mutation = request(action, Some("stash@{0}"), &[]);
            mutation.expected = Some(preview.oid.clone());
            assert_eq!(git.mutate(path, mutation).unwrap_err().code, "stale_stash");
        }
        assert_eq!(git.snapshot(path).unwrap().stashes.len(), 2);
        let mut restore = request("stash_pop", Some("stash@{1}"), &[]);
        restore.expected = Some(preview.oid);
        git.mutate(path, restore).unwrap();
        assert_eq!(git.snapshot(path).unwrap().stashes.len(), 1);
        assert_eq!(
            std::fs::read_to_string(root.join("cat")).unwrap(),
            "first\n"
        );
    }

    #[test]
    fn batch_file_actions_validate_all_paths_before_mutation() {
        let (dir, git) = repo();
        let root = dir.path();
        let path = root.to_str().unwrap();
        for file in ["cat", "dog"] {
            std::fs::write(root.join(file), "base\n").unwrap();
        }
        git.run(root, &["add", "."]).unwrap();
        git.run(root, &["commit", "-m", "base"]).unwrap();
        for file in ["cat", "dog"] {
            std::fs::write(root.join(file), "edited\n").unwrap();
        }
        assert!(git
            .mutate(path, request("discard_file", None, &["cat", "../outside"]))
            .is_err());
        assert_eq!(
            std::fs::read_to_string(root.join("cat")).unwrap(),
            "edited\n"
        );
        git.mutate(path, request("discard_file", None, &["cat", "dog"]))
            .unwrap();
        assert!(git.snapshot(path).unwrap().files.is_empty());
    }

    #[test]
    fn nul_status_preserves_names_and_renames() {
        let files =
            parse_status(b"R  new\nname\0old name\0?? kitten \xf0\x9f\x90\x88\0UU conflict\0");
        assert_eq!(files.len(), 3);
        assert_eq!(files[0].path, "new\nname");
        assert_eq!(files[0].original_path.as_deref(), Some("old name"));
        assert!(files[2].conflicted());
        let odd = parse_status(b"?? invalid-\xff\0?? plain\0");
        assert_eq!(paths::bytes(&odd[0].path), b"invalid-\xff");
        assert_eq!(odd[1].path, "plain");
    }
    #[test]
    fn numstat_parses_counts_renames_and_binary_files() {
        let stats = parse_numstat(b"3\t1\tsrc/a b.ts\0-\t-\tlogo.png\x002\t0\t\0old.ts\0new.ts\0");
        assert_eq!(stats["src/a b.ts"], Some((3, 1)));
        assert_eq!(stats["logo.png"], None);
        assert_eq!(stats["new.ts"], Some((2, 0)));
        assert!(!stats.contains_key("old.ts"));
    }
    #[test]
    fn snapshot_and_details_count_changed_lines() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        // Before the first commit every file is counted directly.
        std::fs::write(dir.path().join("cat.txt"), "one\ntwo\nthree\n").unwrap();
        let file = &git.snapshot(path).unwrap().files[0];
        assert_eq!((file.additions, file.deletions), (Some(3), Some(0)));
        git.mutate(path, request("stage", None, &["cat.txt"]))
            .unwrap();
        git.mutate(path, request("commit", Some("Add cat"), &[]))
            .unwrap();
        std::fs::write(dir.path().join("cat.txt"), "one\nTWO\nthree\nfour").unwrap();
        std::fs::write(dir.path().join("new.txt"), "a\nb").unwrap();
        std::fs::write(dir.path().join("blob.bin"), [0u8, 1, 2]).unwrap();
        let files = git.snapshot(path).unwrap().files;
        let find = |name: &str| files.iter().find(|f| f.path == name).unwrap();
        assert_eq!(find("cat.txt").additions, Some(2));
        assert_eq!(find("cat.txt").deletions, Some(1));
        assert_eq!(find("new.txt").additions, Some(2));
        assert_eq!(find("blob.bin").additions, None);
        let commit = &git.history(path, 1, None, None).unwrap()[0];
        let details = git.details(path, &commit.oid).unwrap();
        assert_eq!(details.files[0].additions, Some(3));
    }
    #[test]
    fn empty_repo_stage_unstage_commit_and_history() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        assert!(git.history(path, 200, None, None).unwrap().is_empty());
        std::fs::write(dir.path().join("cat space.txt"), "hello\n").unwrap();
        git.mutate(path, request("stage", None, &["cat space.txt"]))
            .unwrap();
        git.mutate(path, request("unstage", None, &["cat space.txt"]))
            .unwrap();
        assert_eq!(git.snapshot(path).unwrap().files[0].index, "?");
        git.mutate(path, request("stage", None, &["cat space.txt"]))
            .unwrap();
        git.mutate(path, request("commit", Some("First kitten"), &[]))
            .unwrap();
        let commits = git.history(path, 200, None, None).unwrap();
        assert_eq!(commits.len(), 1);
        assert_eq!(commits[0].subject, "First kitten");
        assert_eq!(git.details(path, &commits[0].oid).unwrap().files.len(), 1);
        assert!(git
            .diff(path, "cat space.txt", "commit", Some(&commits[0].oid))
            .unwrap()
            .text
            .contains("+hello"));
        assert!(git
            .mutate(path, request("branch_create", Some("--help"), &[]))
            .is_err());
    }

    #[test]
    fn unborn_head_ignores_tool_checkpoints_but_shows_remote_history() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        // Create an unreachable commit without creating main, as checkpoint tools do.
        let tree = git.text(dir.path(), &["mktree"]).unwrap();
        let checkpoint = git
            .text(
                dir.path(),
                &["commit-tree", &tree, "-m", "Internal checkpoint"],
            )
            .unwrap();
        git.run(
            dir.path(),
            &["update-ref", "refs/codex/checkpoint", &checkpoint],
        )
        .unwrap();
        assert!(git
            .run(dir.path(), &["rev-parse", "--verify", "HEAD"])
            .is_err());
        assert!(git.history(path, 200, None, None).unwrap().is_empty());
        assert_eq!(git.snapshot(path).unwrap().branch, "main");
        // Remote-only repositories still have useful history before local checkout.
        git.run(
            dir.path(),
            &["update-ref", "refs/remotes/origin/main", &checkpoint],
        )
        .unwrap();
        let history = git.history(path, 200, None, None).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].oid, checkpoint);
    }

    #[test]
    fn graph_excludes_unrelated_tool_commits_and_keeps_detached_head() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let tree = git.text(dir.path(), &["mktree"]).unwrap();
        let checkpoint = git
            .text(
                dir.path(),
                &["commit-tree", &tree, "-m", "Internal checkpoint"],
            )
            .unwrap();
        let user_commit = git
            .text(dir.path(), &["commit-tree", &tree, "-m", "Actual history"])
            .unwrap();
        git.run(
            dir.path(),
            &["update-ref", "refs/codex/checkpoint", &checkpoint],
        )
        .unwrap();
        git.run(dir.path(), &["update-ref", "refs/heads/main", &user_commit])
            .unwrap();
        assert_eq!(git.history(path, 200, None, None).unwrap().len(), 1);
        let detached = git
            .text(dir.path(), &["commit-tree", &tree, "-m", "Detached work"])
            .unwrap();
        git.run(dir.path(), &["switch", "--detach", &detached])
            .unwrap();
        let history = git.history(path, 200, None, None).unwrap();
        assert_eq!(history.len(), 2);
        assert!(history.iter().any(|commit| commit.oid == detached));
        assert!(!history.iter().any(|commit| commit.oid == checkpoint));
        let filtered = git
            .history(path, 200, Some("refs/heads/main"), None)
            .unwrap();
        assert_eq!(filtered.len(), 1);
        assert_eq!(filtered[0].oid, user_commit);
    }
    #[test]
    fn merge_conflict_can_be_resolved_and_continued() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let write_commit = |text: &str| {
            std::fs::write(dir.path().join("cat"), text).unwrap();
            git.mutate(path, request("stage", None, &["cat"])).unwrap();
            git.mutate(path, request("commit", Some(text), &[]))
                .unwrap();
        };
        write_commit("base");
        git.mutate(path, request("branch_create", Some("feature"), &[]))
            .unwrap();
        write_commit("feature");
        git.mutate(path, request("checkout", Some("main"), &[]))
            .unwrap();
        write_commit("main");
        assert!(git
            .mutate(path, request("merge", Some("feature"), &[]))
            .is_err());
        assert_eq!(
            git.snapshot(path).unwrap().operation.as_deref(),
            Some("merge")
        );
        assert!(git
            .mutate(path, request("checkout", Some("feature"), &[]))
            .is_err());
        std::fs::write(dir.path().join("cat"), "resolved").unwrap();
        git.mutate(path, request("stage", None, &["cat"])).unwrap();
        git.mutate(path, request("merge_continue", None, &[]))
            .unwrap();
        assert!(git.snapshot(path).unwrap().operation.is_none());
        assert_eq!(
            git.history(path, 10, None, None).unwrap()[0].parents.len(),
            2
        );
    }
    /// feature: base → feature-a (`cat`) → feature-b (`kitten`); main: base → "main" in `main_file`.
    fn diverged(main_file: &str) -> (tempfile::TempDir, GitService, String, String) {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap().to_owned();
        let commit = |file: &str, text: &str| {
            std::fs::write(dir.path().join(file), text).unwrap();
            git.mutate(&path, request("stage", None, &[file])).unwrap();
            git.mutate(&path, request("commit", Some(text), &[]))
                .unwrap();
            git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap()
        };
        commit("cat", "base");
        git.mutate(&path, request("branch_create", Some("feature"), &[]))
            .unwrap();
        let first = commit("cat", "feature-a");
        let second = commit("kitten", "feature-b");
        git.mutate(&path, request("checkout", Some("main"), &[]))
            .unwrap();
        commit(main_file, "main");
        (dir, git, first, second)
    }
    #[test]
    fn squash_merges_a_branch_into_one_commit() {
        let (dir, git, _, _) = diverged("dog");
        let path = dir.path().to_str().unwrap();
        std::fs::write(dir.path().join("dirty"), "x").unwrap();
        assert!(git
            .mutate(path, request("merge_squash", Some("feature"), &[]))
            .is_err());
        std::fs::remove_file(dir.path().join("dirty")).unwrap();
        assert_eq!(
            git.mutate(path, request("merge_squash", Some("-x"), &[]))
                .unwrap_err()
                .code,
            "invalid_ref"
        );
        let before = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        git.mutate(path, request("merge_squash", Some("feature"), &[]))
            .unwrap();
        // One ordinary commit, with the branch's files and no merge parent.
        let parents = git
            .text(dir.path(), &["rev-list", "--parents", "-n", "1", "HEAD"])
            .unwrap();
        assert_eq!(parents.split_whitespace().nth(1), Some(before.as_str()));
        assert_eq!(parents.split_whitespace().count(), 2);
        assert_eq!(
            std::fs::read_to_string(dir.path().join("kitten")).unwrap(),
            "feature-b"
        );
        assert!(git.snapshot(path).unwrap().files.is_empty());
        assert!(git
            .mutate(path, request("merge_squash", Some("feature"), &[]))
            .is_err());
    }
    #[test]
    fn counts_the_commits_a_merge_would_bring_in() {
        let (dir, git, _, _) = diverged("dog");
        let path = dir.path().to_str().unwrap();
        assert_eq!(git.merge_count(path, "feature").unwrap(), 2);
        assert_eq!(git.merge_count(path, "refs/heads/feature").unwrap(), 2);
        assert_eq!(git.merge_count(path, "main").unwrap(), 0);
        assert_eq!(git.merge_count(path, "-x").unwrap_err().code, "invalid_ref");
        assert!(git.merge_count(path, "missing").is_err());
        git.mutate(path, request("merge", Some("feature"), &[]))
            .unwrap();
        assert_eq!(git.merge_count(path, "feature").unwrap(), 0);
    }
    #[test]
    fn cherry_pick_applies_and_conflicts_can_continue_skip_or_abort() {
        let (dir, git, first, second) = diverged("cat");
        let path = dir.path().to_str().unwrap();
        git.mutate(path, request("cherry_pick", Some(&second), &[]))
            .unwrap();
        assert!(dir.path().join("kitten").exists());
        assert_eq!(
            git.history(path, 10, Some("main"), None).unwrap()[0].subject,
            "feature-b"
        );

        // Conflict, then abort restores the branch tip.
        let tip = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        assert!(git
            .mutate(path, request("cherry_pick", Some(&first), &[]))
            .is_err());
        assert_eq!(
            git.snapshot(path).unwrap().operation.as_deref(),
            Some("cherry-pick")
        );
        assert!(git
            .mutate(path, request("cherry_pick", Some(&first), &[]))
            .is_err());
        git.mutate(path, request("operation_abort", None, &[]))
            .unwrap();
        assert!(git.snapshot(path).unwrap().operation.is_none());
        assert_eq!(git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap(), tip);

        // Conflict, then skip drops the commit.
        assert!(git
            .mutate(path, request("cherry_pick", Some(&first), &[]))
            .is_err());
        git.mutate(path, request("operation_skip", None, &[]))
            .unwrap();
        assert!(git.snapshot(path).unwrap().operation.is_none());
        assert_eq!(git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap(), tip);

        // Conflict, resolve, then continue keeps the original message.
        assert!(git
            .mutate(path, request("cherry_pick", Some(&first), &[]))
            .is_err());
        std::fs::write(dir.path().join("cat"), "resolved").unwrap();
        git.mutate(path, request("stage", None, &["cat"])).unwrap();
        git.mutate(path, request("operation_continue", None, &[]))
            .unwrap();
        assert!(git.snapshot(path).unwrap().operation.is_none());
        assert_eq!(
            git.history(path, 10, Some("main"), None).unwrap()[0].subject,
            "feature-a"
        );
    }
    #[test]
    fn cherry_pick_and_operation_requests_are_validated() {
        let (dir, git, _, _) = diverged("dog");
        let path = dir.path().to_str().unwrap();
        for value in ["main", "--abort", &"0".repeat(40)] {
            assert!(git
                .mutate(path, request("cherry_pick", Some(value), &[]))
                .is_err());
        }
        assert!(git
            .mutate(path, request("operation_continue", None, &[]))
            .is_err());
        git.mutate(path, request("merge", Some("feature"), &[]))
            .unwrap();
        let merge = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        git.run(dir.path(), &["reset", "--hard", "HEAD~1"]).unwrap();
        let error = git
            .mutate(path, request("cherry_pick", Some(&merge), &[]))
            .unwrap_err();
        assert!(error.message.contains("Merge commits"));
        assert!(git.snapshot(path).unwrap().operation.is_none());
    }
    #[test]
    fn rebase_replays_branch_and_conflicts_can_continue_or_abort() {
        let (dir, git, _, _) = diverged("dog");
        let path = dir.path().to_str().unwrap();
        git.mutate(path, request("checkout", Some("feature"), &[]))
            .unwrap();
        let main = git.text(dir.path(), &["rev-parse", "main"]).unwrap();
        assert!(git
            .mutate(path, request("rebase", Some("--root"), &[]))
            .is_err());
        assert!(git
            .mutate(path, request("rebase", Some("missing"), &[]))
            .is_err());
        git.mutate(path, request("rebase", Some("main"), &[]))
            .unwrap();
        let history = git.history(path, 10, Some("feature"), None).unwrap();
        assert_eq!(history[0].subject, "feature-b");
        assert_eq!(history[2].oid, main);
        assert_eq!(git.snapshot(path).unwrap().branch, "feature");

        let (dir, git, _, _) = diverged("cat");
        let path = dir.path().to_str().unwrap();
        git.mutate(path, request("checkout", Some("feature"), &[]))
            .unwrap();
        let tip = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        assert!(git
            .mutate(path, request("rebase", Some("main"), &[]))
            .is_err());
        assert_eq!(
            git.snapshot(path).unwrap().operation.as_deref(),
            Some("rebase")
        );
        git.mutate(path, request("operation_abort", None, &[]))
            .unwrap();
        assert!(git.snapshot(path).unwrap().operation.is_none());
        assert_eq!(git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap(), tip);

        assert!(git
            .mutate(path, request("rebase", Some("main"), &[]))
            .is_err());
        std::fs::write(dir.path().join("cat"), "resolved").unwrap();
        git.mutate(path, request("stage", None, &["cat"])).unwrap();
        git.mutate(path, request("operation_continue", None, &[]))
            .unwrap();
        let snapshot = git.snapshot(path).unwrap();
        assert!(snapshot.operation.is_none());
        assert_eq!(snapshot.branch, "feature");
        let history = git.history(path, 10, Some("feature"), None).unwrap();
        assert_eq!(history[0].subject, "feature-b");
        assert_eq!(history[1].subject, "feature-a");
        assert_eq!(history[2].subject, "main");

        git.run(dir.path(), &["switch", "--detach", "HEAD"])
            .unwrap();
        assert!(git
            .mutate(path, request("rebase", Some("main"), &[]))
            .is_err());
    }
    #[test]
    fn selected_hunks_commit_only_chosen_changes() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let lines: Vec<String> = (1..=30).map(|n| format!("line {n}")).collect();
        std::fs::write(
            dir.path().join("cat.txt"),
            lines.join(
                "
",
            ) + "
",
        )
        .unwrap();
        std::fs::write(
            dir.path().join("other.txt"),
            "other
",
        )
        .unwrap();
        git.mutate(path, request("stage", None, &["cat.txt", "other.txt"]))
            .unwrap();
        git.mutate(path, request("commit", Some("base"), &[]))
            .unwrap();
        let mut edited = lines.clone();
        edited[1] = "line 2 top".into();
        edited[27] = "line 28 bottom".into();
        let edited = edited.join(
            "
",
        ) + "
";
        std::fs::write(dir.path().join("cat.txt"), &edited).unwrap();
        std::fs::write(
            dir.path().join("other.txt"),
            "other edit
",
        )
        .unwrap();
        std::fs::write(
            dir.path().join("new.txt"),
            "a
b
",
        )
        .unwrap();

        let diff = git.diff(path, "cat.txt", "working", None).unwrap().text;
        let (_, hunks) = crate::selected_commit::split_hunks(&diff);
        assert_eq!(hunks.len(), 2);
        assert!(hunks[1].contains("+line 28 bottom"));
        let partial = |paths: &[&str], file: &str, exclude: Vec<String>| {
            let mut request = request("commit_selected", Some("partial"), paths);
            request.hunks = vec![crate::selected_commit::HunkExclusion {
                path: file.into(),
                exclude,
                lines: vec![],
            }];
            request
        };

        // Stale, empty and unsupported selections change nothing.
        let head = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        let stale = hunks[1].replace("bottom", "elsewhere");
        let error = git
            .mutate(path, partial(&["cat.txt"], "cat.txt", vec![stale]))
            .unwrap_err();
        assert_eq!(error.code, "stale_selection");
        assert!(git
            .mutate(path, partial(&["cat.txt"], "cat.txt", hunks.clone()))
            .is_err());
        assert!(git
            .mutate(
                path,
                partial(&["new.txt"], "new.txt", vec!["@@ -0,0 +1,2 @@".into()])
            )
            .is_err());
        assert!(git
            .mutate(
                path,
                partial(&["other.txt"], "cat.txt", vec![hunks[1].clone()])
            )
            .is_err());
        assert_eq!(git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap(), head);

        git.mutate(
            path,
            partial(&["cat.txt", "other.txt"], "cat.txt", vec![hunks[1].clone()]),
        )
        .unwrap();
        let committed = git.text(dir.path(), &["show", "HEAD:cat.txt"]).unwrap();
        assert!(committed.contains("line 2 top"));
        assert!(committed.contains(
            "line 28
"
        ));
        assert_eq!(
            git.text(dir.path(), &["show", "HEAD:other.txt"]).unwrap(),
            "other edit"
        );
        // The worktree keeps everything; only the left-out hunk is still pending.
        assert_eq!(
            std::fs::read_to_string(dir.path().join("cat.txt")).unwrap(),
            edited
        );
        let remaining = git.diff(path, "cat.txt", "working", None).unwrap().text;
        let (_, remaining) = crate::selected_commit::split_hunks(&remaining);
        assert_eq!(remaining.len(), 1);
        assert!(remaining[0].contains("+line 28 bottom"));
        assert!(!remaining[0].contains("line 2 top"));
        let snapshot = git.snapshot(path).unwrap();
        let cat = snapshot.files.iter().find(|f| f.path == "cat.txt").unwrap();
        assert_eq!((cat.index.as_str(), cat.worktree.as_str()), (" ", "M"));
    }
    #[test]
    fn selected_lines_commit_only_chosen_additions_and_removals() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        std::fs::write(dir.path().join("cat.txt"), "one\ntwo\nthree\nfour\n").unwrap();
        git.mutate(path, request("stage", None, &["cat.txt"]))
            .unwrap();
        git.mutate(path, request("commit", Some("base"), &[]))
            .unwrap();
        // One hunk: two lines removed, two added.
        let edited = "one\nTWO\nTHREE\nfour\n";
        std::fs::write(dir.path().join("cat.txt"), edited).unwrap();
        let diff = git.diff(path, "cat.txt", "working", None).unwrap().text;
        let (_, hunks) = crate::selected_commit::split_hunks(&diff);
        assert_eq!(hunks.len(), 1);
        let body: Vec<&str> = hunks[0].split('\n').collect();
        let at = |line: &str| body.iter().position(|l| *l == line).unwrap();
        let commit = |lines: Vec<usize>| {
            let mut request = request("commit_selected", Some("lines"), &["cat.txt"]);
            request.hunks = vec![crate::selected_commit::HunkExclusion {
                path: "cat.txt".into(),
                exclude: vec![],
                lines: vec![crate::selected_commit::LineExclusion {
                    hunk: hunks[0].clone(),
                    lines,
                }],
            }];
            git.mutate(path, request)
        };

        // Context lines, the @@ line and out-of-range lines are refused.
        let head = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        for bad in [0, at(" one"), body.len()] {
            assert_eq!(commit(vec![bad]).unwrap_err().code, "stale_selection");
        }
        // Leaving out every change leaves nothing to commit.
        let all = vec![at("-two"), at("-three"), at("+TWO"), at("+THREE")];
        assert_eq!(commit(all).unwrap_err().code, "invalid_request");
        assert_eq!(git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap(), head);

        // Commit only "two" -> "TWO": keep "three" and leave "+THREE" out.
        commit(vec![at("-three"), at("+THREE")]).unwrap();
        assert_eq!(
            git.text(dir.path(), &["show", "HEAD:cat.txt"]).unwrap(),
            "one\nTWO\nthree\nfour"
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("cat.txt")).unwrap(),
            edited
        );
        let remaining = git.diff(path, "cat.txt", "working", None).unwrap().text;
        assert!(remaining.contains("-three\n+THREE"));
        // TWO is committed, so it is only context in what is left.
        assert!(remaining.contains("\n TWO\n"));
        assert!(!remaining.contains("+TWO") && !remaining.contains("-two"));
    }

    #[test]
    fn stashes_only_the_chosen_files() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        for name in ["cat.txt", "dog.txt"] {
            std::fs::write(dir.path().join(name), "one\n").unwrap();
        }
        git.mutate(path, request("stage", None, &["cat.txt", "dog.txt"]))
            .unwrap();
        git.mutate(path, request("commit", Some("base"), &[]))
            .unwrap();
        std::fs::write(dir.path().join("cat.txt"), "two\n").unwrap();
        std::fs::write(dir.path().join("dog.txt"), "two\n").unwrap();
        std::fs::write(dir.path().join("new.txt"), "new\n").unwrap();
        assert!(git
            .mutate(path, request("stash_save", Some("x"), &["missing.txt"]))
            .is_err());
        git.mutate(
            path,
            request("stash_save", Some("Cat only"), &["cat.txt", "new.txt"]),
        )
        .unwrap();
        let snapshot = git.snapshot(path).unwrap();
        let left: Vec<&str> = snapshot.files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(left, ["dog.txt"]);
        assert_eq!(snapshot.stashes.len(), 1);
        git.mutate(path, request("stash_pop", Some("stash@{0}"), &[]))
            .unwrap();
        assert_eq!(
            std::fs::read_to_string(dir.path().join("cat.txt")).unwrap(),
            "two\n"
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("new.txt")).unwrap(),
            "new\n"
        );
    }

    #[test]
    fn discards_chosen_lines_and_keeps_the_rest() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        std::fs::write(dir.path().join("cat.txt"), "one\ntwo\nthree\nfour\n").unwrap();
        git.mutate(path, request("stage", None, &["cat.txt"]))
            .unwrap();
        git.mutate(path, request("commit", Some("base"), &[]))
            .unwrap();
        std::fs::write(dir.path().join("cat.txt"), "one\nTWO\nTHREE\nfour\n").unwrap();
        let hunk = || {
            let diff = git.diff(path, "cat.txt", "working", None).unwrap().text;
            crate::selected_commit::split_hunks(&diff).1.remove(0)
        };
        let discard = |hunk: &str, lines: Vec<usize>| {
            let mut request = request("discard_lines", Some("cat.txt"), &[]);
            request.hunks = vec![crate::selected_commit::HunkExclusion {
                path: "cat.txt".into(),
                exclude: vec![],
                lines: vec![crate::selected_commit::LineExclusion {
                    hunk: hunk.into(),
                    lines,
                }],
            }];
            git.mutate(path, request)
        };
        let first = hunk();
        let body: Vec<&str> = first.split('\n').collect();
        let at = |line: &str| body.iter().position(|l| *l == line).unwrap();
        // Context lines and stale hunks are refused; nothing changes.
        assert_eq!(
            discard(&first, vec![at(" one")]).unwrap_err().code,
            "stale_selection"
        );
        assert!(discard("@@ -1 +1 @@\n-gone\n+here", vec![1]).is_err());

        // Discard only two -> TWO: "two" comes back in place, THREE stays.
        discard(&first, vec![at("-two"), at("+TWO")]).unwrap();
        assert_eq!(
            std::fs::read_to_string(dir.path().join("cat.txt")).unwrap(),
            "one\ntwo\nTHREE\nfour\n"
        );
        // The index is untouched: nothing was staged.
        assert_eq!(
            git.text(dir.path(), &["diff", "--cached", "--name-only"])
                .unwrap(),
            ""
        );
        // Discarding the rest restores the committed file.
        let rest = hunk();
        let body: Vec<&str> = rest.split('\n').collect();
        let changes: Vec<usize> = (1..body.len())
            .filter(|&i| body[i].starts_with(['+', '-']))
            .collect();
        discard(&rest, changes).unwrap();
        assert_eq!(
            std::fs::read_to_string(dir.path().join("cat.txt")).unwrap(),
            "one\ntwo\nthree\nfour\n"
        );
    }

    #[test]
    fn split_hunks_separates_header_and_hunks() {
        let (header, hunks) = crate::selected_commit::split_hunks(concat!(
            "diff --git a/x b/x\n--- a/x\n+++ b/x\n",
            "@@ -1 +1 @@\n-a\n+b\n",
            "@@ -9 +9 @@\n-c\n+d\n\\ No newline at end of file\n",
        ));
        assert_eq!(header, "diff --git a/x b/x\n--- a/x\n+++ b/x");
        assert_eq!(
            hunks,
            vec![
                "@@ -1 +1 @@\n-a\n+b",
                "@@ -9 +9 @@\n-c\n+d\n\\ No newline at end of file"
            ]
        );
    }
    #[test]
    fn branches_and_tags_start_at_a_chosen_commit_and_commits_can_be_checked_out() {
        let (dir, git, first, second) = diverged("dog");
        let path = dir.path().to_str().unwrap();
        let at = |base: &str, action: &str, value: &str| {
            let mut request = request(action, Some(value), &[]);
            request.base = Some(base.into());
            request
        };
        git.mutate(path, at(&first, "branch_create", "from-first"))
            .unwrap();
        let snapshot = git.snapshot(path).unwrap();
        assert_eq!(snapshot.branch, "from-first");
        assert_eq!(git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap(), first);
        git.mutate(path, at(&second, "tag_create", "v-second"))
            .unwrap();
        assert_eq!(
            git.text(dir.path(), &["rev-parse", "v-second^{commit}"])
                .unwrap(),
            second
        );
        // An annotated tag is labelled on the commit it tags, not its tag object.
        git.text(
            dir.path(),
            &["tag", "-a", "v-annotated", "-m", "Release", &second],
        )
        .unwrap();
        let references = git.snapshot(path).unwrap().references;
        for name in ["refs/tags/v-second", "refs/tags/v-annotated"] {
            let tag = references.iter().find(|r| r.name == name).unwrap();
            assert_eq!(tag.oid, second, "{name}");
            assert!(tag.date.is_some(), "{name}");
        }
        for bad in ["main", "--orphan", ""] {
            assert!(git.mutate(path, at(bad, "branch_create", "x")).is_err());
        }
        git.mutate(path, request("checkout_detached", Some(&second), &[]))
            .unwrap();
        assert_eq!(git.snapshot(path).unwrap().branch, "Detached HEAD");
        assert!(git
            .mutate(path, request("checkout_detached", Some("main"), &[]))
            .is_err());
    }
    #[test]
    fn reverts_commits_and_stops_on_conflicts() {
        let (dir, git, _, _) = diverged("dog");
        let path = dir.path().to_str().unwrap();
        let head = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        git.mutate(path, request("revert", Some(&head), &[]))
            .unwrap();
        assert!(!dir.path().join("dog").exists());
        assert!(git.history(path, 1, Some("HEAD"), None).unwrap()[0]
            .subject
            .starts_with("Revert"));

        // Reverting an older edit of `cat` conflicts with a later edit of the same line.
        let (dir, git, _, _) = diverged("cat");
        let path = dir.path().to_str().unwrap();
        let earlier = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        std::fs::write(dir.path().join("cat"), "later").unwrap();
        git.mutate(path, request("stage", None, &["cat"])).unwrap();
        git.mutate(path, request("commit", Some("later"), &[]))
            .unwrap();
        assert!(git
            .mutate(path, request("revert", Some(&earlier), &[]))
            .is_err());
        assert_eq!(
            git.snapshot(path).unwrap().operation.as_deref(),
            Some("revert")
        );
        git.mutate(path, request("operation_abort", None, &[]))
            .unwrap();
        assert!(git.snapshot(path).unwrap().operation.is_none());
    }
    #[test]
    fn remote_roundtrip() {
        let (dir, git) = repo();
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        git.run(
            dir.path(),
            &["remote", "add", "origin", remote.path().to_str().unwrap()],
        )
        .unwrap();
        std::fs::write(dir.path().join("cat"), "hello").unwrap();
        let path = dir.path().to_str().unwrap();
        git.mutate(path, request("stage", None, &["cat"])).unwrap();
        git.mutate(path, request("commit", Some("hello"), &[]))
            .unwrap();
        let head = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        assert_eq!(
            git.snapshot(path).unwrap().unpushed,
            std::slice::from_ref(&head)
        );
        git.mutate(path, request("push", Some("origin"), &[]))
            .unwrap();
        git.mutate(path, request("fetch", None, &[])).unwrap();
        let snapshot = git.snapshot(path).unwrap();
        assert_eq!(snapshot.upstream.as_deref(), Some("origin/main"));
        assert!(snapshot.unpushed.is_empty());
        // Pushing does not name the remote's default branch; cloning or this does.
        assert_eq!(snapshot.default_branch, None);
        git.run(dir.path(), &["remote", "set-head", "origin", "main"])
            .unwrap();
        assert_eq!(
            git.snapshot(path).unwrap().default_branch.as_deref(),
            Some("main")
        );
    }

    #[test]
    fn interactive_rebase_squashes_reorders_and_drops_unpushed_commits() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let commit = |file: &str, text: &str| {
            std::fs::write(dir.path().join(file), text).unwrap();
            git.mutate(path, request("stage", None, &[file])).unwrap();
            git.mutate(path, request("commit", Some(text), &[]))
                .unwrap();
            git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap()
        };
        let base = commit("base", "base");
        let a = commit("a", "add a");
        let b = commit("b", "add b");
        let c = commit("c", "add c");
        let d = commit("d", "add d");
        let step = |action: &str, oid: &str| RebaseStep {
            action: action.into(),
            oid: oid.into(),
        };
        let rebase = |plan: Vec<RebaseStep>| {
            let mut request = request("rebase_interactive", None, &[]);
            request.base = Some(base.clone());
            request.plan = plan;
            git.mutate(path, request)
        };
        // A plan that leaves out a commit is refused.
        assert!(rebase(vec![step("pick", &a)]).is_err());
        assert!(rebase(vec![
            step("squash", &a),
            step("pick", &b),
            step("pick", &c),
            step("pick", &d)
        ])
        .is_err());
        rebase(vec![
            step("pick", &c),
            step("pick", &a),
            step("fixup", &b),
            step("drop", &d),
        ])
        .unwrap();
        let log = git
            .text(
                dir.path(),
                &["log", "--format=%s", &format!("{base}..HEAD")],
            )
            .unwrap();
        assert_eq!(log.lines().collect::<Vec<_>>(), ["add a", "add c"]);
        assert!(dir.path().join("b").exists());
        assert!(!dir.path().join("d").exists());
        assert!(git.snapshot(path).unwrap().operation.is_none());
    }

    #[test]
    fn rewrites_refuse_plans_too_long_to_hand_to_git() {
        let (dir, git) = repo();
        // fast-import builds the history in one process; one commit per file write.
        let mut stream = String::new();
        for n in 0..=MAX_REWRITE + 1 {
            stream.push_str(&format!(
                "commit refs/heads/main\ncommitter Test <test@example.com> {n} +0000\ndata 1\n{}\nM 644 inline f\ndata 1\n{}\n",
                n % 10,
                n % 10
            ));
        }
        git.run_with_input(dir.path(), &["fast-import", "--quiet"], stream.as_bytes())
            .unwrap();
        git.run(dir.path(), &["reset", "--hard", "main"]).unwrap();
        let base = git
            .text(dir.path(), &["rev-list", "--max-parents=0", "HEAD"])
            .unwrap();
        let plan: Vec<RebaseStep> = git
            .text(
                dir.path(),
                &["rev-list", "--reverse", &format!("{base}..HEAD")],
            )
            .unwrap()
            .lines()
            .map(|oid| RebaseStep {
                action: "pick".into(),
                oid: oid.into(),
            })
            .collect();
        assert_eq!(plan.len(), MAX_REWRITE + 1);
        let mut request = request("rebase_interactive", None, &[]);
        request.base = Some(base);
        request.plan = plan;
        let error = git
            .mutate(dir.path().to_str().unwrap(), request)
            .unwrap_err();
        assert!(error.message.contains("at most 500"), "{}", error.message);
    }

    #[test]
    fn rewrites_keep_merges_and_pushed_history_needs_confirmation() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let commit = |file: &str, text: &str| {
            std::fs::write(dir.path().join(file), text).unwrap();
            git.run(dir.path(), &["add", file]).unwrap();
            git.run(dir.path(), &["commit", "-m", text]).unwrap();
            git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap()
        };
        let base = commit("base", "base");
        let a = commit("a", "add a");
        git.run(dir.path(), &["checkout", "-b", "side"]).unwrap();
        commit("s", "side work");
        git.run(dir.path(), &["checkout", "main"]).unwrap();
        let b = commit("b", "add b");
        git.run(
            dir.path(),
            &["merge", "--no-ff", "-m", "merge side", "side"],
        )
        .unwrap();
        let merge = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        let c = commit("c", "add c");
        let step = |action: &str, oid: &str| RebaseStep {
            action: action.into(),
            oid: oid.into(),
        };
        let rewrite = |plan: Vec<RebaseStep>, force: bool| {
            let mut request = request("rebase_interactive", None, &[]);
            request.base = Some(base.clone());
            request.plan = plan;
            request.force = force;
            git.mutate(path, request)
        };
        // Across a merge the order is fixed and the merge is always kept.
        assert!(rewrite(
            vec![
                step("pick", &b),
                step("pick", &a),
                step("pick", &merge),
                step("pick", &c)
            ],
            false
        )
        .is_err());
        assert!(rewrite(
            vec![
                step("pick", &a),
                step("pick", &b),
                step("drop", &merge),
                step("pick", &c)
            ],
            false
        )
        .is_err());
        rewrite(
            vec![
                step("pick", &a),
                step("fixup", &b),
                step("pick", &merge),
                step("drop", &c),
            ],
            false,
        )
        .unwrap();
        let log = git
            .text(
                dir.path(),
                &[
                    "log",
                    "--format=%s",
                    "--first-parent",
                    &format!("{base}..HEAD"),
                ],
            )
            .unwrap();
        assert_eq!(log.lines().collect::<Vec<_>>(), ["merge side", "add a"]);
        assert_eq!(
            git.text(dir.path(), &["rev-list", "--merges", "--count", "HEAD"])
                .unwrap(),
            "1"
        );
        assert!(dir.path().join("s").exists() && dir.path().join("b").exists());
        assert!(!dir.path().join("c").exists());

        // Pushed commits need the user's confirmation.
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        let url = remote.path().to_str().unwrap();
        git.run(dir.path(), &["remote", "add", "origin", url])
            .unwrap();
        git.run(dir.path(), &["push", "-u", "origin", "main"])
            .unwrap();
        let tip = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        let line: Vec<String> = git
            .text(
                dir.path(),
                &[
                    "rev-list",
                    "--reverse",
                    "--first-parent",
                    &format!("{base}..HEAD"),
                ],
            )
            .unwrap()
            .lines()
            .map(str::to_owned)
            .collect();
        let plan = || vec![step("pick", &line[0]), step("pick", &line[1])];
        assert_eq!(rewrite(plan(), false).unwrap_err().code, "already_pushed");
        // Keeping everything as it was is allowed once confirmed.
        rewrite(plan(), true).unwrap();
        assert_eq!(git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap(), tip);
    }

    #[test]
    fn history_filters_by_author_and_dates() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        for (message, author, date) in [
            (
                "Old fix",
                "Tabby <tabby@example.com>",
                "2020-01-05T10:00:00",
            ),
            (
                "New fix",
                "Tabby <tabby@example.com>",
                "2026-03-10T10:00:00",
            ),
            ("Other fix", "Kit <kit@example.com>", "2026-03-11T10:00:00"),
        ] {
            // Git's date limits read the commit date, which a normal commit shares.
            git.run_with_env(
                dir.path(),
                &[
                    "commit",
                    "--allow-empty",
                    "-m",
                    message,
                    &format!("--author={author}"),
                    &format!("--date={date}"),
                ],
                None,
                &[("GIT_COMMITTER_DATE", date)],
            )
            .unwrap();
        }
        let find = |query: &str, author: Option<&str>, since: Option<&str>, until: Option<&str>| {
            let filter = HistoryFilter {
                author: author.map(String::from),
                since: since.map(String::from),
                until: until.map(String::from),
            };
            git.search_history_filtered(path, query, false, &filter)
                .unwrap()
                .into_iter()
                .map(|commit| commit.subject)
                .collect::<Vec<_>>()
        };
        assert_eq!(find("", Some("tabby"), None, None), ["New fix", "Old fix"]);
        assert_eq!(
            find("fix", Some("tabby"), Some("2026-01-01"), None),
            ["New fix"]
        );
        // Both days are included.
        assert_eq!(
            find("", None, Some("2026-03-10"), Some("2026-03-10")),
            ["New fix"]
        );
        // The author is literal text, not a pattern.
        assert!(find("", Some("Tab.y"), None, None).is_empty());
        // Without a query or filter there is nothing to look for.
        assert!(find("", None, None, None).is_empty());
        for (since, author) in [
            (Some("2026-3-1"), None),
            (Some("--all"), None),
            (None, Some("")),
        ] {
            let filter = HistoryFilter {
                author: author.map(String::from),
                since: since.map(String::from),
                until: None,
            };
            assert!(git
                .search_history_filtered(path, "", false, &filter)
                .is_err());
        }
    }

    #[test]
    fn updates_one_submodule_searches_history_and_finds_unpushed_tags() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        std::fs::write(dir.path().join("cat"), "hello").unwrap();
        git.run(dir.path(), &["add", "cat"]).unwrap();
        git.run(dir.path(), &["commit", "-m", "Feed the cat"])
            .unwrap();
        git.run(
            dir.path(),
            &["commit", "--allow-empty", "-m", "Walk the dog"],
        )
        .unwrap();
        let found = git.search_history(path, "FEED", false).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].subject, "Feed the cat");
        let oid = found[0].oid.clone();
        assert_eq!(
            git.search_history(path, &oid[..8], false).unwrap()[0].oid,
            oid
        );
        assert!(git.search_history(path, "", false).unwrap().is_empty());

        // Tags on the branch that the remote lacks.
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        let url = remote.path().to_str().unwrap();
        git.run(dir.path(), &["remote", "add", "origin", url])
            .unwrap();
        git.run(dir.path(), &["tag", "v1", &oid]).unwrap();
        git.run(dir.path(), &["tag", "v2"]).unwrap();
        git.run(dir.path(), &["push", "-u", "origin", "main", "v1"])
            .unwrap();
        assert_eq!(git.unpushed_tags(path).unwrap(), ["v2"]);

        // A submodule that is not one of this repository's is refused.
        let mut one = request("submodule_update", Some("not-a-submodule"), &[]);
        one.value = Some("not-a-submodule".into());
        assert!(git.mutate(path, one).is_err());
    }

    #[test]
    fn force_push_with_lease_replaces_only_the_branch_it_last_saw() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        let url = remote.path().to_str().unwrap();
        git.run(dir.path(), &["remote", "add", "origin", url])
            .unwrap();
        let commit = |text: &str| {
            std::fs::write(dir.path().join("cat"), text).unwrap();
            git.mutate(path, request("stage", None, &["cat"])).unwrap();
            git.mutate(path, request("commit", Some(text), &[]))
                .unwrap();
        };
        commit("one");
        commit("two");
        git.mutate(path, request("push", Some("origin"), &[]))
            .unwrap();
        let pushed = git.text(dir.path(), &["rev-parse", "origin/main"]).unwrap();
        git.run(dir.path(), &["reset", "--hard", "HEAD~1"]).unwrap();
        commit("rewritten");
        let force = |expected: &str| {
            let mut request = request("push_force_lease", None, &[]);
            request.base = Some(expected.into());
            git.mutate(path, request)
        };
        let head = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        // A lease on anything but what the remote-tracking branch shows is refused.
        assert!(force(&head).is_err());
        force(&pushed).unwrap();
        let remote_main = git.text(remote.path(), &["rev-parse", "main"]).unwrap();
        assert_eq!(remote_main, head);
    }

    #[test]
    fn large_changed_files_are_reported_unless_lfs_stores_them() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let size = LARGE_FILE_WARNING + 1;
        for name in ["video.mov", "model.bin"] {
            std::fs::File::create(dir.path().join(name))
                .unwrap()
                .set_len(size)
                .unwrap();
        }
        std::fs::write(dir.path().join("small.txt"), "hi").unwrap();
        std::fs::write(
            dir.path().join(".gitattributes"),
            "*.bin filter=lfs diff=lfs merge=lfs -text
",
        )
        .unwrap();
        let large = git.snapshot(path).unwrap().large_files;
        assert_eq!(large.len(), 1);
        assert_eq!(large[0].path, "video.mov");
        assert_eq!(large[0].size, size);
    }

    #[test]
    fn push_sends_tags_made_in_the_app_with_the_branch() {
        let (dir, git) = repo();
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        let url = remote.path().to_str().unwrap();
        git.run(dir.path(), &["remote", "add", "origin", url])
            .unwrap();
        std::fs::write(dir.path().join("cat"), "hello").unwrap();
        let path = dir.path().to_str().unwrap();
        git.mutate(path, request("stage", None, &["cat"])).unwrap();
        git.mutate(path, request("commit", Some("hello"), &[]))
            .unwrap();
        git.mutate(path, request("push", Some("origin"), &[]))
            .unwrap();
        git.mutate(path, request("tag_create", Some("v1.0.0"), &[]))
            .unwrap();
        git.mutate(path, request("tag_create", Some("later"), &[]))
            .unwrap();
        let mut push = request("push", Some("origin"), &[]);
        push.tags = vec!["v1.0.0".into()];
        git.mutate(path, push).unwrap();
        let tags = git.text(remote.path(), &["tag", "--list"]).unwrap();
        assert_eq!(tags.trim(), "v1.0.0");
        let mut missing = request("push", Some("origin"), &[]);
        missing.tags = vec!["nope".into()];
        assert!(git.mutate(path, missing).is_err());
    }

    #[test]
    fn pull_merges_diverged_work_and_fast_forward_only_refuses() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        let url = remote.path().to_str().unwrap();
        git.run(dir.path(), &["remote", "add", "origin", url])
            .unwrap();
        let commit = |root: &Path, file: &str, text: &str| {
            std::fs::write(root.join(file), text).unwrap();
            let path = root.to_str().unwrap();
            git.mutate(path, request("stage", None, &[file])).unwrap();
            git.mutate(path, request("commit", Some(text), &[]))
                .unwrap();
        };
        commit(dir.path(), "cat", "base");
        git.mutate(path, request("push", Some("origin"), &[]))
            .unwrap();
        // A teammate pushes from their own clone while we commit locally.
        let other = tempfile::tempdir().unwrap();
        git.run(other.path(), &["clone", "-b", "main", url, "."])
            .unwrap();
        for (key, value) in [("user.name", "Teammate"), ("user.email", "t@example.com")] {
            git.run(other.path(), &["config", key, value]).unwrap();
        }
        commit(other.path(), "dog", "theirs");
        git.run(other.path(), &["push"]).unwrap();
        commit(dir.path(), "kitten", "ours");
        git.mutate(path, request("fetch", None, &[])).unwrap();

        assert!(git
            .mutate(path, request("pull_ff_only", None, &[]))
            .is_err());
        git.mutate(path, request("pull", None, &[])).unwrap();
        let parents = git
            .text(dir.path(), &["rev-list", "--parents", "-n", "1", "HEAD"])
            .unwrap();
        assert_eq!(parents.split_whitespace().count(), 3);
        assert!(dir.path().join("dog").exists());
        let snapshot = git.snapshot(path).unwrap();
        assert_eq!((snapshot.ahead, snapshot.behind), (2, 0));
    }
    /// A repository and a teammate's clone, each with a commit the other lacks.
    fn with_teammate() -> (tempfile::TempDir, [tempfile::TempDir; 2], GitService) {
        let (dir, git) = repo();
        let remote = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let url = remote.path().to_str().unwrap();
        let commit = |root: &Path, file: &str| {
            std::fs::write(root.join(file), file).unwrap();
            git.run(root, &["add", file]).unwrap();
            git.run(root, &["commit", "-m", file]).unwrap();
        };
        git.run(remote.path(), &["init", "--bare", "-b", "main"])
            .unwrap();
        git.run(dir.path(), &["checkout", "-B", "main"]).unwrap();
        git.run(dir.path(), &["remote", "add", "origin", url])
            .unwrap();
        commit(dir.path(), "base");
        git.run(dir.path(), &["push", "-u", "origin", "main"])
            .unwrap();
        git.run(other.path(), &["clone", url, "."]).unwrap();
        for (key, value) in [("user.name", "Teammate"), ("user.email", "t@example.com")] {
            git.run(other.path(), &["config", key, value]).unwrap();
        }
        commit(other.path(), "theirs");
        git.run(other.path(), &["push"]).unwrap();
        commit(dir.path(), "ours");
        (dir, [remote, other], git)
    }
    #[test]
    fn pull_follows_git_configuration_in_two_steps() {
        let parents = |git: &GitService, root: &Path| {
            git.text(root, &["rev-list", "--parents", "-n", "1", "HEAD"])
                .unwrap()
                .split_whitespace()
                .count()
                - 1
        };
        let (dir, _keep, git) = with_teammate();
        let path = dir.path().to_str().unwrap();
        git.mutate(path, request("pull", None, &[])).unwrap();
        assert_eq!(parents(&git, dir.path()), 2);
        // The same message and reflog name as `git pull` gives.
        let subject = git
            .text(dir.path(), &["log", "-g", "-1", "--format=%s%n%gs"])
            .unwrap();
        assert!(subject.starts_with("Merge branch 'main' of "), "{subject}");
        assert!(subject.lines().nth(1).unwrap().starts_with("pull"));

        let (dir, _keep, git) = with_teammate();
        let path = dir.path().to_str().unwrap();
        git.run(dir.path(), &["config", "pull.ff", "only"]).unwrap();
        let error = git.mutate(path, request("pull", None, &[])).unwrap_err();
        assert!(
            error.message.contains("Not possible to fast-forward"),
            "{}",
            error.message
        );
        git.run(dir.path(), &["config", "pull.rebase", "true"])
            .unwrap();
        git.mutate(path, request("pull", None, &[])).unwrap();
        assert_eq!(parents(&git, dir.path()), 1);
        assert!(dir.path().join("theirs").exists() && dir.path().join("ours").exists());
        assert_eq!(git.snapshot(path).unwrap().behind, 0);
    }
    #[test]
    fn pull_carries_local_changes_past_incoming_commits() {
        let carry = || Mutation {
            changes: Some("move".into()),
            ..request("pull", None, &[])
        };
        // The teammate changed the same file, on another line or on the same one.
        let setup = |theirs: &str, ours: &str| {
            let (dir, keep, git) = with_teammate();
            let other = keep[1].path();
            git.run(other, &["config", "core.autocrlf", "false"])
                .unwrap();
            let write = |root: &Path, text: &str| std::fs::write(root.join("lines"), text).unwrap();
            git.run(dir.path(), &["pull", "--no-rebase", "--no-edit"])
                .unwrap();
            write(dir.path(), "1\n2\n3\n4\n5\n6\n7\n");
            git.run(dir.path(), &["add", "lines"]).unwrap();
            git.run(dir.path(), &["commit", "-m", "lines"]).unwrap();
            git.run(dir.path(), &["push"]).unwrap();
            git.run(other, &["pull"]).unwrap();
            write(other, theirs);
            git.run(other, &["commit", "-am", "their edit"]).unwrap();
            git.run(other, &["push"]).unwrap();
            write(dir.path(), ours);
            std::fs::write(dir.path().join("new"), "untracked").unwrap();
            (dir, keep, git)
        };
        let read = |dir: &tempfile::TempDir, name: &str| {
            std::fs::read_to_string(dir.path().join(name)).unwrap_or_default()
        };

        let (dir, _keep, git) = setup("one\n2\n3\n4\n5\n6\n7\n", "1\n2\n3\n4\n5\n6\nseven\n");
        let path = dir.path().to_str().unwrap();
        // An older stash must never be mistaken for the one made here.
        std::fs::write(dir.path().join("ours"), "older work").unwrap();
        git.run(dir.path(), &["stash", "push", "-m", "older", "--", "ours"])
            .unwrap();
        let blocked = git.mutate(path, request("pull", None, &[])).unwrap_err();
        assert!(
            blocked.message.contains("overwritten by merge"),
            "{}",
            blocked.message
        );
        git.mutate(path, carry()).unwrap();
        assert_eq!(read(&dir, "lines"), "one\n2\n3\n4\n5\n6\nseven\n");
        assert_eq!(read(&dir, "new"), "untracked");
        let snapshot = git.snapshot(path).unwrap();
        assert_eq!(snapshot.behind, 0);
        assert_eq!(snapshot.stashes.len(), 1);
        assert!(snapshot.stashes[0].message.contains("older"));

        // Conflicting edits are marked in the file, and the stash stays as a copy.
        let (dir, _keep, git) = setup("one\n2\n3\n4\n5\n6\n7\n", "uno\n2\n3\n4\n5\n6\n7\n");
        let path = dir.path().to_str().unwrap();
        let error = git.mutate(path, carry()).unwrap_err();
        assert_eq!(error.code, "changes_conflict");
        assert!(read(&dir, "lines").contains("<<<<<<<"));
        let snapshot = git.snapshot(path).unwrap();
        assert_eq!((snapshot.behind, snapshot.stashes.len()), (0, 1));

        // A pull that cannot happen puts the changes straight back.
        let (dir, _keep, git) = setup("one\n2\n3\n4\n5\n6\n7\n", "1\n2\n3\n4\n5\n6\nseven\n");
        let path = dir.path().to_str().unwrap();
        git.run(dir.path(), &["commit", "--allow-empty", "-m", "diverge"])
            .unwrap();
        let only = Mutation {
            action: "pull_ff_only".into(),
            ..carry()
        };
        assert!(git.mutate(path, only).is_err());
        assert_eq!(read(&dir, "lines"), "1\n2\n3\n4\n5\n6\nseven\n");
        assert_eq!(read(&dir, "new"), "untracked");
        assert!(git.snapshot(path).unwrap().stashes.is_empty());
        let stash = Mutation {
            changes: Some("stash".into()),
            ..request("pull", None, &[])
        };
        assert_eq!(git.mutate(path, stash).unwrap_err().code, "invalid_request");
    }
    #[test]
    fn adds_chosen_changes_to_an_earlier_commit() {
        let (dir, git) = repo();
        let (root, path) = (dir.path(), dir.path().to_str().unwrap());
        let write = |name: &str, text: &str| std::fs::write(root.join(name), text).unwrap();
        let commit = |message: &str| {
            git.run(root, &["add", "-A"]).unwrap();
            git.run(root, &["commit", "-m", message]).unwrap();
            git.text(root, &["rev-parse", "HEAD"]).unwrap()
        };
        let show = |what: &str| git.text(root, &["show", what]).unwrap();
        write("cat.txt", "1\n2\n3\n4\n5\n6\n7\n8\n9\n");
        let first = commit("first");
        write("cat.txt", "1\n2\n3\n4\nfive\n6\n7\n8\n9\n");
        let target = commit("target");
        write("dog.txt", "dog\n");
        commit("later");
        // Two hunks, of which only the second is chosen, and unrelated staged work.
        let edited = "one\n2\n3\n4\nfive\n6\n7\n8\nnine\n";
        write("cat.txt", edited);
        write("dog.txt", "staged dog\n");
        git.run(root, &["add", "dog.txt"]).unwrap();
        write("dog.txt", "working dog\n");
        write("bird.txt", "new\n");
        let before = git.text(root, &["rev-parse", "HEAD"]).unwrap();
        let diff = git.diff(path, "cat.txt", "working", None).unwrap().text;
        let (_, hunks) = crate::selected_commit::split_hunks(&diff);
        // Nearby edits share a hunk, so leave out the first line by position.
        let line = |text: &str| hunks[0].split('\n').position(|l| l == text).unwrap();
        let chosen = |oid: &str| Mutation {
            hunks: vec![crate::selected_commit::HunkExclusion {
                path: "cat.txt".into(),
                exclude: vec![],
                lines: vec![crate::selected_commit::LineExclusion {
                    hunk: hunks[0].clone(),
                    lines: vec![line("-1"), line("+one")],
                }],
            }],
            ..request("commit_fixup", Some(oid), &["cat.txt", "bird.txt"])
        };
        git.mutate(path, chosen(&target)).unwrap();
        let log = git
            .text(root, &["log", "--format=%s", "--reverse"])
            .unwrap();
        assert_eq!(log, "first\ntarget\nlater");
        assert_eq!(git.text(root, &["rev-parse", "HEAD~2"]).unwrap(), first);
        for commit in ["HEAD~1", "HEAD"] {
            assert_eq!(
                show(&format!("{commit}:cat.txt")),
                "1\n2\n3\n4\nfive\n6\n7\n8\nnine"
            );
            assert_eq!(show(&format!("{commit}:bird.txt")), "new");
        }
        // Working files and the unchecked file's staging are as they were.
        assert_eq!(
            std::fs::read_to_string(root.join("cat.txt")).unwrap(),
            edited
        );
        assert_eq!(show(":dog.txt"), "staged dog");
        assert_eq!(show("HEAD:dog.txt"), "dog");
        assert_eq!(
            git.snapshot(path)
                .unwrap()
                .files
                .iter()
                .map(|file| file.path.as_str())
                .collect::<Vec<_>>(),
            ["cat.txt", "dog.txt"]
        );

        // Undo brings the old commits back with the changes still in place.
        let undo = git.snapshot(path).unwrap().undo.unwrap();
        git.mutate(path, request("undo", Some(&undo.id), &[]))
            .unwrap();
        assert_eq!(git.text(root, &["rev-parse", "HEAD"]).unwrap(), before);
        assert_eq!(
            std::fs::read_to_string(root.join("cat.txt")).unwrap(),
            edited
        );
        assert_eq!(
            std::fs::read_to_string(root.join("bird.txt")).unwrap(),
            "new\n"
        );

        // Changes to a file the commit did not have yet are refused whole.
        let error = git
            .mutate(path, request("commit_fixup", Some(&first), &["dog.txt"]))
            .unwrap_err();
        assert_eq!(error.code, "fixup_conflict");
        assert_eq!(git.text(root, &["rev-parse", "HEAD"]).unwrap(), before);
        assert!(!root.join(".git/index.lock").exists());
        assert!(git
            .mutate(path, request("commit_fixup", Some(&target), &[]))
            .is_err());
        // So are pushed commits.
        git.run(root, &["update-ref", "refs/remotes/origin/main", &target])
            .unwrap();
        let error = git
            .mutate(path, request("commit_fixup", Some(&target), &["cat.txt"]))
            .unwrap_err();
        assert_eq!(error.code, "already_pushed");
    }
    #[test]
    fn transfers_report_progress_and_a_cancelled_pull_changes_nothing() {
        let (dir, _keep, git) = with_teammate();
        let path = dir.path().to_str().unwrap();
        let before = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        // With submodule.recurse, plain `git pull` runs: it must not start either.
        for recurse in ["false", "true"] {
            git.run(dir.path(), &["config", "submodule.recurse", recurse])
                .unwrap();
            let stopped = transfer::Transfer::new(|_| {});
            assert!(stopped.cancel().unwrap());
            let error = stopped
                .during(|| git.mutate(path, request("pull", None, &[])))
                .unwrap_err();
            assert_eq!(error.code, "cancelled");
            let head = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
            assert_eq!(head, before);
        }
        git.run(dir.path(), &["config", "submodule.recurse", "false"])
            .unwrap();

        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        let running = transfer::Transfer::new(move |progress| log.lock().unwrap().push(progress));
        running
            .during(|| git.mutate(path, request("pull", None, &[])))
            .unwrap();
        assert!(dir.path().join("theirs").exists());
        assert!(seen.lock().unwrap().iter().any(|p| p.percent == Some(100)));
        // Too late: the merge is done.
        assert!(!running.cancel().unwrap());
    }
    #[test]
    fn clones_with_submodules_and_keeps_a_clone_without_them() {
        let module = tempfile::tempdir().unwrap();
        let (dir, git) = repo();
        git.run(module.path(), &["init", "-b", "main"]).unwrap();
        for (key, value) in [("user.name", "Test"), ("user.email", "t@example.com")] {
            git.run(module.path(), &["config", key, value]).unwrap();
        }
        std::fs::write(module.path().join("toy"), "ball").unwrap();
        git.run(module.path(), &["add", "toy"]).unwrap();
        git.run(module.path(), &["commit", "-m", "toy"]).unwrap();
        let url = module.path().to_str().unwrap();
        let allow = "protocol.file.allow=always";
        git.run(dir.path(), &["-c", allow, "submodule", "add", url, "toys"])
            .unwrap();
        git.run(dir.path(), &["commit", "-m", "Add toys"]).unwrap();
        let source = dir.path().to_str().unwrap();

        let home = tempfile::tempdir().unwrap();
        let target = home.path().join("refused");
        let target_path = target.to_str().unwrap();
        // Git refuses local submodules by default: the clone itself still counts.
        let created = git.clone_repository(source, target_path).unwrap();
        assert!(created.submodule_error.is_some());
        assert!(target.join(".gitmodules").exists() && !target.join("toys/toy").exists());
        // Never clone over existing files.
        assert!(git.clone_repository(source, target_path).is_err());
        assert!(target.join(".gitmodules").exists());

        #[cfg(windows)]
        let allowed = {
            let wrapper = home.path().join("git-allow.cmd");
            std::fs::write(&wrapper, format!("@git -c {allow} %*\r\n")).unwrap();
            wrapper
        };
        #[cfg(unix)]
        let allowed = {
            use std::os::unix::fs::PermissionsExt;
            let wrapper = home.path().join("git-allow");
            std::fs::write(&wrapper, format!("#!/bin/sh\nexec git -c {allow} \"$@\"\n")).unwrap();
            std::fs::set_permissions(&wrapper, std::fs::Permissions::from_mode(0o755)).unwrap();
            wrapper
        };
        let git = GitService::new(allowed.to_str().unwrap().into());
        let target = home.path().join("complete");
        let created = git
            .clone_repository(source, target.to_str().unwrap())
            .unwrap();
        assert_eq!(created.submodule_error, None);
        assert!(target.join("toys/toy").exists());
    }
    #[test]
    fn a_cancelled_clone_leaves_the_folder_as_it_was() {
        let home = tempfile::tempdir().unwrap();
        let fill = |root: &Path| {
            std::fs::create_dir_all(root.join(".git/objects")).unwrap();
            let object = root.join(".git/objects/pack");
            std::fs::write(&object, "x").unwrap();
            // Git's objects are read-only.
            let mut permissions = std::fs::metadata(&object).unwrap().permissions();
            permissions.set_readonly(true);
            std::fs::set_permissions(&object, permissions).unwrap();
            std::fs::write(root.join("file"), "x").unwrap();
        };
        let new = home.path().join("new");
        fill(&new);
        remove_clone(&new, false);
        assert!(!new.exists());
        let empty = home.path().join("empty");
        fill(&empty);
        remove_clone(&empty, true);
        assert_eq!(std::fs::read_dir(&empty).unwrap().count(), 0);
    }
    #[test]
    fn remote_status_fetches_counts_without_touching_the_branch() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        // Without a remote there is nothing to fetch or compare.
        let status = git.remote_status(path, true).unwrap();
        assert_eq!((status.upstream, status.fetched), (None, false));
        assert!(!status.dirty);
        std::fs::write(dir.path().join("new"), "untracked").unwrap();
        assert!(git.remote_status(path, false).unwrap().dirty);
        std::fs::remove_file(dir.path().join("new")).unwrap();

        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        let url = remote.path().to_str().unwrap();
        git.run(dir.path(), &["remote", "add", "origin", url])
            .unwrap();
        let commit = |root: &Path, file: &str, text: &str| {
            std::fs::write(root.join(file), text).unwrap();
            let path = root.to_str().unwrap();
            git.mutate(path, request("stage", None, &[file])).unwrap();
            git.mutate(path, request("commit", Some(text), &[]))
                .unwrap();
        };
        commit(dir.path(), "cat", "base");
        git.mutate(path, request("push", Some("origin"), &[]))
            .unwrap();
        let other = tempfile::tempdir().unwrap();
        git.run(other.path(), &["clone", "-b", "main", url, "."])
            .unwrap();
        for (key, value) in [("user.name", "Teammate"), ("user.email", "t@example.com")] {
            git.run(other.path(), &["config", key, value]).unwrap();
        }
        commit(other.path(), "dog", "theirs");
        git.run(other.path(), &["push"]).unwrap();
        commit(dir.path(), "kitten", "ours");
        std::fs::write(dir.path().join("cat"), "uncommitted").unwrap();
        let head = git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();

        // Counting alone does not fetch, so the teammate's commit is unknown.
        let status = git.remote_status(path, false).unwrap();
        assert!(status.dirty);
        assert_eq!((status.ahead, status.behind, status.fetched), (1, 0, false));
        let status = git.remote_status(path, true).unwrap();
        assert_eq!(status.upstream.as_deref(), Some("origin/main"));
        assert_eq!((status.ahead, status.behind, status.fetched), (1, 1, true));
        // Only remote-tracking refs moved: no pull, and local edits survive.
        assert_eq!(git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap(), head);
        assert!(!dir.path().join("dog").exists());
        assert_eq!(
            std::fs::read_to_string(dir.path().join("cat")).unwrap(),
            "uncommitted"
        );

        // An unreachable remote reports the last known counts instead of failing.
        git.run(
            dir.path(),
            &["remote", "set-url", "origin", "/no/such/remote"],
        )
        .unwrap();
        let status = git.remote_status(path, true).unwrap();
        assert_eq!((status.ahead, status.behind, status.fetched), (1, 1, false));
    }
    #[test]
    fn undoes_only_the_unpushed_tip_and_keeps_its_changes_staged() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let commit = |name: &str, text: &str| {
            std::fs::write(dir.path().join(name), text).unwrap();
            git.mutate(path, request("stage", None, &[name])).unwrap();
            git.mutate(path, request("commit", Some(text), &[]))
                .unwrap();
            git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap()
        };
        let undo = |oid: &str| git.mutate(path, request("commit_undo", Some(oid), &[]));
        let first = commit("cat", "one");
        assert_eq!(undo(&first).unwrap_err().code, "invalid_request");
        let second = commit("cat", "two");
        let third = commit("dog", "woof");
        // Only the current tip can be undone.
        assert_eq!(undo(&second).unwrap_err().code, "stale_request");
        undo(&third).unwrap();
        assert_eq!(
            git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap(),
            second
        );
        let staged = git.snapshot(path).unwrap().files;
        assert_eq!(
            staged
                .iter()
                .map(|f| (f.path.as_str(), f.index.as_str()))
                .collect::<Vec<_>>(),
            [("dog", "A")]
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("dog")).unwrap(),
            "woof"
        );

        // Once a remote branch contains the commit it must be reverted instead.
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        git.run(
            dir.path(),
            &["remote", "add", "origin", remote.path().to_str().unwrap()],
        )
        .unwrap();
        git.run(dir.path(), &["push", "origin", "main"]).unwrap();
        git.mutate(path, request("fetch", None, &[])).unwrap();
        assert_eq!(undo(&second).unwrap_err().code, "already_pushed");
    }

    #[test]
    fn adds_and_removes_worktrees_and_updates_submodules() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        std::fs::write(dir.path().join("cat"), "one").unwrap();
        git.run(dir.path(), &["add", "cat"]).unwrap();
        git.run(dir.path(), &["commit", "-m", "one"]).unwrap();
        let linked = git.linked(path).unwrap();
        assert_eq!(linked.worktrees.len(), 1);
        assert!(linked.worktrees[0].main && linked.worktrees[0].current);
        assert_eq!(linked.worktrees[0].branch.as_deref(), Some("main"));
        assert!(linked.submodules.is_empty() && !linked.lfs.used);

        // A new branch in a new folder, then an existing branch.
        let outside = tempfile::tempdir().unwrap();
        let folder = outside.path().join("feature");
        let folder = folder.to_str().unwrap();
        let add = |folder: &str, branch: &str| {
            let mut request = request("worktree_add", Some(folder), &[]);
            request.target = Some(branch.into());
            git.mutate(path, request)
        };
        add(folder, "feature").unwrap();
        assert!(Path::new(folder).join("cat").exists());
        let worktrees = git.linked(path).unwrap().worktrees;
        let added = worktrees.iter().find(|w| !w.main).unwrap();
        assert_eq!(added.branch.as_deref(), Some("feature"));
        assert!(!added.current);
        // Refused: relative or non-empty folders, and a branch already checked out.
        assert_eq!(add("relative", "x").unwrap_err().code, "invalid_path");
        assert_eq!(add(folder, "y").unwrap_err().code, "invalid_path");
        let other = outside.path().join("other");
        assert!(add(other.to_str().unwrap(), "main").is_err());
        // The main worktree cannot be removed; a dirty one is kept by Git.
        let main = worktrees.iter().find(|w| w.main).unwrap().path.clone();
        let remove = |folder: &str| git.mutate(path, request("worktree_remove", Some(folder), &[]));
        assert_eq!(remove(&main).unwrap_err().code, "invalid_request");
        std::fs::write(Path::new(folder).join("cat"), "edited").unwrap();
        assert!(remove(&added.path).is_err());
        std::fs::write(Path::new(folder).join("cat"), "one").unwrap();
        remove(&added.path).unwrap();
        assert!(!Path::new(folder).exists());
        assert_eq!(git.linked(path).unwrap().worktrees.len(), 1);

        // A submodule, cloned uninitialized, then updated.
        let (library, _) = repo();
        std::fs::write(library.path().join("lib"), "code").unwrap();
        git.run(library.path(), &["add", "lib"]).unwrap();
        git.run(library.path(), &["commit", "-m", "lib"]).unwrap();
        git.run(dir.path(), &["config", "protocol.file.allow", "always"])
            .unwrap();
        git.run(
            dir.path(),
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "add",
                library.path().to_str().unwrap(),
                "vendor/lib",
            ],
        )
        .unwrap();
        git.run(dir.path(), &["commit", "-m", "add lib"]).unwrap();
        let submodules = git.linked(path).unwrap().submodules;
        assert_eq!(submodules.len(), 1);
        assert_eq!(submodules[0].path, "vendor/lib");
        assert_eq!(submodules[0].state, "ready");
        git.run(dir.path(), &["submodule", "deinit", "--all"])
            .unwrap();
        assert_eq!(
            git.linked(path).unwrap().submodules[0].state,
            "uninitialized"
        );
        git.mutate(path, request("submodule_update", None, &[]))
            .unwrap();
        assert_eq!(git.linked(path).unwrap().submodules[0].state, "ready");
        assert!(dir.path().join("vendor/lib/lib").exists());
    }
    #[test]
    fn parses_worktree_and_submodule_listings() {
        let worktrees = parse_worktrees(
            "worktree C:/code/app\nHEAD abc\nbranch refs/heads/main\n\nworktree C:/code/app 2\nHEAD def\ndetached\nlocked\nprunable gitdir file points to non-existent location\n",
        );
        assert_eq!(worktrees.len(), 2);
        assert_eq!(worktrees[1].path, "C:/code/app 2");
        assert!(!worktrees[1].main && worktrees[1].locked && worktrees[1].prunable);
        assert_eq!(worktrees[1].branch, None);
        let submodules = parse_submodules(
            " 1111111111111111111111111111111111111111 lib/a (v1.0)\n-2222222222222222222222222222222222222222 lib/b c\n+3333333333333333333333333333333333333333 lib/c (heads/main)\n",
        );
        let summary: Vec<_> = submodules
            .iter()
            .map(|s| (s.path.as_str(), s.state.as_str()))
            .collect();
        assert_eq!(
            summary,
            [
                ("lib/a", "ready"),
                ("lib/b c", "uninitialized"),
                ("lib/c", "changed")
            ]
        );
    }
    #[test]
    fn compares_branches_like_a_pull_request() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let commit = |name: &str, text: &str| {
            std::fs::write(dir.path().join(name), text).unwrap();
            git.run(dir.path(), &["add", name]).unwrap();
            git.run(dir.path(), &["commit", "-m", text]).unwrap();
        };
        commit("cat", "one\n");
        git.run(dir.path(), &["switch", "-c", "feature"]).unwrap();
        commit("dog", "woof\n");
        commit("cat", "one\ntwo\n");
        git.run(dir.path(), &["switch", "main"]).unwrap();
        commit("bird", "tweet\n");

        let compared = git.compare(path, "main", Some("feature"), false).unwrap();
        let subjects = |commits: &[Commit]| -> Vec<String> {
            commits
                .iter()
                .map(|commit| commit.subject.clone())
                .collect()
        };
        assert_eq!(
            subjects(&compared.ahead),
            ["one\ntwo".replace('\n', " "), "woof".into()]
        );
        assert_eq!(subjects(&compared.behind), ["tweet"]);
        // Only the feature's own changes, not main's bird.
        let files: Vec<_> = compared
            .files
            .iter()
            .map(|file| (file.path.as_str(), file.index.as_str(), file.additions))
            .collect();
        assert_eq!(files, [("cat", "M", Some(1)), ("dog", "A", Some(1))]);
        let range = format!("{}..{}", compared.merge_base.unwrap(), compared.head);
        let diff = git.diff(path, "cat", "compare", Some(&range)).unwrap();
        assert!(diff.text.contains("+two"));
        assert!(git
            .diff(path, "cat", "compare", Some("main..feature"))
            .is_err());
        assert_eq!(
            git.compare(path, "main", Some("missing"), false)
                .unwrap_err()
                .code,
            "invalid_ref"
        );
        assert!(git
            .compare(path, "main", Some("--output=x"), false)
            .is_err());

        // Directly, main's bird counts too, as a change feature lacks.
        let direct = git.compare(path, "main", Some("feature"), true).unwrap();
        assert_eq!(direct.from.as_deref(), Some(direct.base.as_str()));
        let files: Vec<_> = direct
            .files
            .iter()
            .map(|file| (file.path.as_str(), file.index.as_str()))
            .collect();
        assert_eq!(files, [("bird", "D"), ("cat", "M"), ("dog", "A")]);

        // Against the working files, edits not yet committed are included.
        std::fs::write(dir.path().join("bird"), "tweet\nchirp\n").unwrap();
        let first = git
            .text(dir.path(), &["rev-list", "--max-parents=0", "HEAD"])
            .unwrap();
        let working = git.compare(path, &first, None, false).unwrap();
        assert!(working.working);
        assert_eq!(subjects(&working.ahead), ["tweet"]);
        let bird = working
            .files
            .iter()
            .find(|file| file.path == "bird")
            .unwrap();
        assert_eq!((bird.index.as_str(), bird.additions), ("A", Some(2)));
        let diff = git
            .diff(path, "bird", "compare", Some(&format!("{first}..")))
            .unwrap();
        assert!(diff.text.contains("+chirp"));
    }
    #[test]
    fn identity_round_trips_through_a_config_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gitconfig");
        std::fs::write(&path, "").unwrap();
        let scope = ["--file", path.to_str().unwrap()];
        let git = GitService::new("git".into());
        let identity = |name: &str, email: &str| Identity {
            name: name.into(),
            email: email.into(),
        };
        assert_eq!(git.identity(&scope), identity("", ""));
        git.set_identity(&scope, &identity(" Ada Kitten ", " ada@example.com "))
            .unwrap();
        let saved = identity("Ada Kitten", "ada@example.com");
        assert_eq!(git.identity(&scope), saved);
        // Invalid requests change nothing.
        for (name, email) in [
            ("", "ada@example.com"),
            ("...", "ada@example.com"),
            ("Ada\nKitten", "ada@example.com"),
            ("Other", ""),
            ("Other", "ada"),
            ("Other", "a da@example.com"),
            ("Other", "<ada@example.com>"),
        ] {
            assert!(git.set_identity(&scope, &identity(name, email)).is_err());
        }
        assert_eq!(git.identity(&scope), saved);
        // An identity kept in an included file counts too.
        let main = dir.path().join("main");
        std::fs::write(&main, "[include]\n\tpath = gitconfig\n").unwrap();
        assert_eq!(git.identity(&["--file", main.to_str().unwrap()]), saved);
    }
    #[test]
    fn signing_settings_round_trip_through_a_config_file() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("gitconfig");
        std::fs::write(&file, "").unwrap();
        let file = file.to_str().unwrap();
        let scope = ["--file", file];
        let git = GitService::new("git".into());
        assert_eq!(
            git.signing(&scope),
            Signing {
                enabled: false,
                format: "openpgp".into(),
                key: String::new()
            }
        );
        let ssh = Signing {
            enabled: true,
            format: "ssh".into(),
            key: " ~/.ssh/id_ed25519.pub ".into(),
        };
        git.set_signing(&scope, &ssh).unwrap();
        assert_eq!(
            git.signing(&scope),
            Signing {
                key: "~/.ssh/id_ed25519.pub".into(),
                ..ssh
            }
        );
        // Turning it off keeps the format; an empty key is removed.
        git.set_signing(
            &scope,
            &Signing {
                enabled: false,
                format: "ssh".into(),
                key: String::new(),
            },
        )
        .unwrap();
        let off = git.signing(&scope);
        assert!(!off.enabled && off.key.is_empty() && off.format == "ssh");
        // Invalid requests change nothing.
        let invalid = |format: &str, key: &str| {
            git.set_signing(
                &scope,
                &Signing {
                    enabled: true,
                    format: format.into(),
                    key: key.into(),
                },
            )
            .unwrap_err()
            .code
        };
        assert_eq!(invalid("pgp", "ABC"), "invalid_request");
        assert_eq!(invalid("ssh", ""), "invalid_request");
        assert_eq!(invalid("openpgp", "ABC\nevil"), "invalid_request");
        assert!(!git.signing(&scope).enabled);
    }
    #[test]
    fn rewords_an_older_unpushed_commit_and_keeps_later_ones() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let head = || git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        let commit = |name: &str, text: &str| {
            std::fs::write(dir.path().join(name), text).unwrap();
            git.mutate(path, request("stage", None, &[name])).unwrap();
            git.mutate(path, request("commit", Some(text), &[]))
                .unwrap();
            head()
        };
        let reword = |oid: &str, message: &str| {
            let mut request = request("commit_reword", Some(oid), &[]);
            request.target = Some(message.into());
            git.mutate(path, request)
        };
        let first = commit("cat", "one");
        // Published history cannot be reworded.
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        git.run(
            dir.path(),
            &["remote", "add", "origin", remote.path().to_str().unwrap()],
        )
        .unwrap();
        git.run(dir.path(), &["push", "-u", "origin", "main"])
            .unwrap();
        assert_eq!(reword(&first, "x").unwrap_err().code, "already_pushed");

        let second = commit("dog", "two");
        // A different author, so authorship is seen to survive the rewrite.
        std::fs::write(dir.path().join("bird"), "three").unwrap();
        git.run(dir.path(), &["add", "bird"]).unwrap();
        git.run(
            dir.path(),
            &[
                "commit",
                "-m",
                "three\n\nwith a body",
                "--author",
                "Tabby <tabby@example.com>",
                "--date",
                "2001-02-03T04:05:06+01:00",
            ],
        )
        .unwrap();
        // Uncommitted work is left exactly as it was.
        std::fs::write(dir.path().join("cat"), "edited").unwrap();
        std::fs::write(dir.path().join("new"), "untracked").unwrap();

        reword(&second, "two, reworded\n\nNow with a description").unwrap();
        assert_eq!(
            git.text(dir.path(), &["log", "--format=%B%x00", "-n", "3"])
                .unwrap(),
            "three\n\nwith a body\n\x00\ntwo, reworded\n\nNow with a description\n\x00\none\n\x00"
        );
        assert_eq!(
            git.text(
                dir.path(),
                &["log", "-1", "--format=%an <%ae> %ad", "--date=iso-strict"]
            )
            .unwrap(),
            "Tabby <tabby@example.com> 2001-02-03T04:05:06+01:00"
        );
        // The pushed commit is shared; trees are unchanged.
        assert_eq!(
            git.text(dir.path(), &["rev-parse", "HEAD~2"]).unwrap(),
            first
        );
        assert_eq!(
            git.text(dir.path(), &["ls-tree", "--name-only", "HEAD"])
                .unwrap(),
            "bird\ncat\ndog"
        );
        let files = git.snapshot(path).unwrap().files;
        assert_eq!(files.len(), 2);
        assert_eq!(
            std::fs::read_to_string(dir.path().join("cat")).unwrap(),
            "edited"
        );

        // The old commit is no longer on the branch, and messages are required.
        assert_eq!(reword(&second, "x").unwrap_err().code, "invalid_request");
        assert_eq!(reword(&head(), "  ").unwrap_err().code, "invalid_request");

        // Confirmed, a pushed commit can be reworded too; the branch then
        // diverges from its upstream until it is force pushed.
        let mut confirmed = request("commit_reword", Some(&first), &[]);
        confirmed.target = Some("one, reworded".into());
        confirmed.force = true;
        git.mutate(path, confirmed).unwrap();
        assert_eq!(
            git.text(dir.path(), &["log", "--format=%s", "HEAD~2", "-1"])
                .unwrap(),
            "one, reworded"
        );
        let snapshot = git.snapshot(path).unwrap();
        assert_eq!((snapshot.ahead, snapshot.behind), (3, 1));
    }
    #[test]
    fn amends_the_unpushed_tip_and_resets_to_earlier_commits() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let head = || git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        let commit = |name: &str, text: &str| {
            std::fs::write(dir.path().join(name), text).unwrap();
            git.mutate(path, request("stage", None, &[name])).unwrap();
            git.mutate(path, request("commit", Some(text), &[]))
                .unwrap();
            head()
        };
        let amend = |message: &str, paths: &[&str], base: &str| {
            let mut request = request("commit_selected", Some(message), paths);
            request.amend = true;
            request.base = Some(base.into());
            git.mutate(path, request)
        };
        let first = commit("cat", "one");
        let second = commit("dog", "two");

        // Amend with a new file and message: one commit replaces the tip.
        std::fs::write(dir.path().join("bird"), "tweet").unwrap();
        amend("two, with a bird", &["bird"], &second).unwrap();
        let amended = head();
        assert_ne!(amended, second);
        assert_eq!(
            git.text(dir.path(), &["log", "--format=%s", "-n", "2"])
                .unwrap(),
            "two, with a bird\none"
        );
        assert_eq!(
            git.text(dir.path(), &["show", "HEAD:bird"]).unwrap(),
            "tweet"
        );
        // Message only: no files needed, and nothing else changes.
        amend("two (reworded)", &[], &amended).unwrap();
        assert_eq!(
            git.text(dir.path(), &["ls-tree", "--name-only", "HEAD"])
                .unwrap(),
            "bird\ncat\ndog"
        );
        assert!(git.snapshot(path).unwrap().files.is_empty());
        // A stale tip and the first commit are refused.
        assert_eq!(amend("x", &[], &amended).unwrap_err().code, "stale_request");

        // Reset back to the first commit keeps the later changes staged.
        let mut reset = request("reset_to", Some(&first), &[]);
        git.mutate(path, reset).unwrap();
        assert_eq!(head(), first);
        let files: Vec<String> = git
            .snapshot(path)
            .unwrap()
            .files
            .iter()
            .map(|f| format!("{}{}", f.index, f.path))
            .collect();
        assert_eq!(files, ["Abird", "Adog"]);
        // Not the tip itself, and not a commit outside the branch.
        reset = request("reset_to", Some(&first), &[]);
        assert_eq!(git.mutate(path, reset).unwrap_err().code, "invalid_request");
        reset = request("reset_to", Some(&"0".repeat(40)), &[]);
        assert!(git.mutate(path, reset).is_err());

        // Once pushed, earlier commits can no longer be reset to.
        git.mutate(path, request("commit", Some("again"), &[]))
            .unwrap();
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        git.run(
            dir.path(),
            &["remote", "add", "origin", remote.path().to_str().unwrap()],
        )
        .unwrap();
        git.run(dir.path(), &["push", "origin", "main"]).unwrap();
        git.mutate(path, request("fetch", None, &[])).unwrap();
        reset = request("reset_to", Some(&first), &[]);
        assert_eq!(git.mutate(path, reset).unwrap_err().code, "already_pushed");
        assert_eq!(amend("x", &[], &head()).unwrap_err().code, "already_pushed");
    }

    #[test]
    fn renames_a_branch_without_overwriting_another() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        std::fs::write(dir.path().join("cat"), "meow").unwrap();
        git.mutate(path, request("stage", None, &["cat"])).unwrap();
        git.mutate(path, request("commit", Some("first"), &[]))
            .unwrap();
        git.run(dir.path(), &["branch", "topic"]).unwrap();
        git.run(dir.path(), &["branch", "other"]).unwrap();
        let rename = |from: &str, to: &str| {
            let mut request = request("branch_rename", Some(from), &[]);
            request.target = Some(to.into());
            git.mutate(path, request)
        };
        assert_eq!(rename("missing", "x").unwrap_err().code, "invalid_ref");
        assert!(rename("topic", "other").is_err());
        assert!(rename("topic", "bad name").is_err());
        assert!(rename("topic", "-x").is_err());
        rename("topic", "feature/topic").unwrap();
        // The current branch can be renamed too, and stays checked out.
        rename("main", "trunk").unwrap();
        let snapshot = git.snapshot(path).unwrap();
        let names: Vec<&str> = snapshot
            .references
            .iter()
            .map(|r| r.name.as_str())
            .collect();
        assert!(
            names.contains(&"refs/heads/feature/topic") && !names.contains(&"refs/heads/topic")
        );
        assert_eq!(snapshot.branch, "trunk");
    }

    #[test]
    fn lists_recent_branches_and_reference_dates() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        std::fs::write(dir.path().join("cat"), "meow").unwrap();
        git.mutate(path, request("stage", None, &["cat"])).unwrap();
        git.mutate(path, request("commit", Some("first"), &[]))
            .unwrap();
        for name in ["older", "newer", "gone"] {
            git.run(dir.path(), &["branch", name]).unwrap();
        }
        for name in ["older", "gone", "newer", "main"] {
            git.mutate(path, request("checkout", Some(name), &[]))
                .unwrap();
        }
        git.run(dir.path(), &["branch", "-D", "gone"]).unwrap();
        let snapshot = git.snapshot(path).unwrap();
        // Newest first, without duplicates or deleted branches.
        assert_eq!(snapshot.recent_branches, ["main", "newer", "older"]);
        assert!(snapshot
            .references
            .iter()
            .all(|reference| reference.date.as_deref().is_some_and(|d| d.contains('T'))));
    }

    #[test]
    fn filters_history_to_a_file_and_blames_its_lines() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let commit = |name: &str, text: &str, message: &str| {
            std::fs::write(dir.path().join(name), text).unwrap();
            git.mutate(path, request("stage", None, &[name])).unwrap();
            git.mutate(path, request("commit", Some(message), &[]))
                .unwrap();
        };
        commit("cat.txt", "meow\npurr\n", "Add cat");
        commit("dog.txt", "woof\n", "Add dog");
        commit("cat.txt", "meow\nPURR\n", "Shout purr");
        let subjects = |file: Option<&str>| -> Vec<String> {
            git.history(path, 50, None, file)
                .unwrap()
                .into_iter()
                .map(|c| c.subject)
                .collect()
        };
        assert_eq!(subjects(Some("cat.txt")), ["Shout purr", "Add cat"]);
        assert_eq!(subjects(None).len(), 3);
        assert!(git.history(path, 50, None, Some("../outside")).is_err());

        // Uncommitted lines are attributed to the all-zero commit.
        std::fs::write(dir.path().join("cat.txt"), "meow\nPURR\nhiss\n").unwrap();
        let blame = git.blame(path, "cat.txt", None).unwrap();
        let by_line: Vec<(String, String)> = blame
            .lines
            .iter()
            .map(|line| {
                let summary = blame.commits[&line.oid].summary.clone();
                (line.text.clone(), summary)
            })
            .collect();
        assert_eq!(by_line[0], ("meow".into(), "Add cat".into()));
        assert_eq!(by_line[1], ("PURR".into(), "Shout purr".into()));
        assert_eq!(blame.lines[2].oid, "0".repeat(40));
        assert_eq!(blame.commits[&blame.lines[0].oid].author, "Test User");
        assert!(git.blame(path, "../outside", None).is_err());
    }

    #[test]
    fn adds_renames_and_removes_remotes() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let remote = |action: &str, value: &str, target: Option<&str>| {
            let mut request = request(action, Some(value), &[]);
            request.target = target.map(str::to_owned);
            git.mutate(path, request)
        };
        remote("remote_add", "origin", Some("https://example.com/cat.git")).unwrap();
        assert!(remote("remote_add", "origin", Some("https://example.com/x.git")).is_err());
        assert!(remote("remote_add", "bad name", Some("https://example.com/x.git")).is_err());
        assert!(remote("remote_add", "a/b", Some("https://example.com/x.git")).is_err());
        assert!(remote("remote_add", "upstream", Some("--upload-pack=evil")).is_err());
        assert!(remote("remote_add", "upstream", Some("")).is_err());
        remote(
            "remote_add",
            "upstream",
            Some("git@example.com:kitten/cat.git"),
        )
        .unwrap();
        let snapshot = git.snapshot(path).unwrap();
        assert_eq!(
            snapshot.remote_urls.get("upstream").map(String::as_str),
            Some("git@example.com:kitten/cat.git")
        );
        assert!(remote("remote_rename", "upstream", Some("origin")).is_err());
        remote("remote_rename", "upstream", Some("fork")).unwrap();
        assert!(remote("remote_remove", "missing", None).is_err());
        remote("remote_remove", "origin", None).unwrap();
        assert_eq!(git.snapshot(path).unwrap().remotes, ["fork"]);
    }

    #[test]
    fn pushes_and_deletes_tags_on_the_remote() {
        let (dir, git) = repo();
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        git.run(
            dir.path(),
            &["remote", "add", "origin", remote.path().to_str().unwrap()],
        )
        .unwrap();
        std::fs::write(dir.path().join("cat"), "meow").unwrap();
        let path = dir.path().to_str().unwrap();
        git.mutate(path, request("stage", None, &["cat"])).unwrap();
        git.mutate(path, request("commit", Some("first"), &[]))
            .unwrap();
        git.mutate(path, request("tag_create", Some("v1.0.0"), &[]))
            .unwrap();
        let tags = || {
            git.text(
                remote.path(),
                &["for-each-ref", "--format=%(refname)", "refs/tags"],
            )
            .unwrap()
        };
        let mut missing = request("tag_push", Some("v9"), &[]);
        assert_eq!(git.mutate(path, missing).unwrap_err().code, "invalid_ref");
        missing = request("tag_push", Some("v1.0.0"), &[]);
        missing.target = Some("upstream".into());
        assert_eq!(
            git.mutate(path, missing).unwrap_err().code,
            "invalid_request"
        );

        git.mutate(path, request("tag_push", Some("v1.0.0"), &[]))
            .unwrap();
        assert_eq!(tags(), "refs/tags/v1.0.0");
        // Deleting on the remote keeps the local tag.
        git.mutate(path, request("tag_remote_delete", Some("v1.0.0"), &[]))
            .unwrap();
        assert_eq!(tags(), "");
        assert!(git
            .snapshot(path)
            .unwrap()
            .references
            .iter()
            .any(|r| r.name == "refs/tags/v1.0.0"));
    }

    #[test]
    fn deletes_a_branch_on_its_remote_only() {
        let (dir, git) = repo();
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        git.run(
            dir.path(),
            &["remote", "add", "origin", remote.path().to_str().unwrap()],
        )
        .unwrap();
        std::fs::write(dir.path().join("cat"), "hello").unwrap();
        let path = dir.path().to_str().unwrap();
        git.mutate(path, request("stage", None, &["cat"])).unwrap();
        git.mutate(path, request("commit", Some("hello"), &[]))
            .unwrap();
        git.run(dir.path(), &["push", "origin", "main", "main:old/topic"])
            .unwrap();
        git.mutate(path, request("fetch", None, &[])).unwrap();

        for bad in [
            "refs/remotes/origin/HEAD",
            "refs/remotes/origin/missing",
            "refs/heads/main",
            "refs/remotes/upstream/old/topic",
        ] {
            let error = git
                .mutate(path, request("remote_branch_delete", Some(bad), &[]))
                .unwrap_err();
            assert_eq!(error.code, "invalid_ref", "{bad}");
        }
        git.mutate(
            path,
            request(
                "remote_branch_delete",
                Some("refs/remotes/origin/old/topic"),
                &[],
            ),
        )
        .unwrap();
        let on_remote = git
            .text(remote.path(), &["for-each-ref", "--format=%(refname)"])
            .unwrap();
        assert_eq!(on_remote.trim(), "refs/heads/main");
        // The remote-tracking ref goes too, and the local branch is untouched.
        let refs = git.snapshot(path).unwrap().references;
        assert!(!refs
            .iter()
            .any(|r| r.name == "refs/remotes/origin/old/topic"));
        assert!(refs.iter().any(|r| r.name == "refs/heads/main"));
    }

    #[test]
    fn renamed_files_binary_previews_stashes_and_linked_worktrees() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        std::fs::write(dir.path().join("old name"), "original\n").unwrap();
        std::fs::write(dir.path().join("binary"), [0u8, 1, 2]).unwrap();
        git.mutate(path, request("stage", None, &["old name", "binary"]))
            .unwrap();
        git.mutate(path, request("commit", Some("Initial files"), &[]))
            .unwrap();
        git.run(dir.path(), &["mv", "old name", "kitten 🐈.txt"])
            .unwrap();
        std::fs::write(dir.path().join("kitten 🐈.txt"), "changed\n").unwrap();
        // Staging an already-indexed rename must not re-add its deleted source.
        git.mutate(path, request("stage", None, &["kitten 🐈.txt"]))
            .unwrap();
        git.mutate(
            path,
            request("unstage", None, &["kitten 🐈.txt", "old name"]),
        )
        .unwrap();
        git.mutate(path, request("stash_save", Some("rename in progress"), &[]))
            .unwrap();
        let stashed_status = git.snapshot(path).unwrap();
        assert!(
            stashed_status.files.is_empty(),
            "Unexpected changes after stash: {:?}",
            stashed_status.files
        );
        git.mutate(path, request("stash_pop", Some("stash@{0}"), &[]))
            .unwrap();
        assert!(!git.snapshot(path).unwrap().files.is_empty());
        std::fs::write(dir.path().join("binary"), [0u8, 5, 6]).unwrap();
        assert!(git.diff(path, "binary", "unstaged", None).unwrap().binary);
        let worktree_parent = tempfile::tempdir().unwrap();
        let worktree = worktree_parent.path().join("linked");
        git.run(
            dir.path(),
            &[
                "worktree",
                "add",
                "-b",
                "linked",
                worktree.to_str().unwrap(),
            ],
        )
        .unwrap();
        let linked = git.snapshot(worktree.to_str().unwrap()).unwrap();
        assert_eq!(linked.branch, "linked");
        assert!(Arc::ptr_eq(
            &git.lock_for(dir.path()).unwrap(),
            &git.lock_for(&worktree).unwrap()
        ));
    }

    #[test]
    fn large_untracked_files_have_explicit_preview_limit() {
        let (dir, git) = repo();
        std::fs::write(dir.path().join("large.txt"), vec![b'a'; 2_000_001]).unwrap();
        let diff = git
            .diff(dir.path().to_str().unwrap(), "large.txt", "untracked", None)
            .unwrap();
        assert!(diff.truncated);
        assert!(diff.text.contains("2 MB"));
    }

    #[test]
    fn large_diffs_stop_being_read_at_the_preview_limit() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let args = ["diff", "HEAD", "--", "large.txt"];
        std::fs::write(
            dir.path().join("large.txt"),
            "base
",
        )
        .unwrap();
        git.run(dir.path(), &["add", "."]).unwrap();
        git.run(dir.path(), &["commit", "-m", "Large"]).unwrap();
        std::fs::write(
            dir.path().join("large.txt"),
            "changed line
"
            .repeat(1_000_000),
        )
        .unwrap();
        let full = git.run(dir.path(), &args).unwrap();
        assert!(full.len() > 5 * PREVIEW_LIMIT);
        let read = git.run_limited(dir.path(), &args, PREVIEW_LIMIT).unwrap();
        assert!(read == full[..=PREVIEW_LIMIT]);
        // Exactly at the limit, nothing is missing.
        assert!(git.run_limited(dir.path(), &args, full.len()).unwrap() == full);
        let diff = git.diff(path, "large.txt", "working", None).unwrap();
        assert!(diff.truncated && !diff.binary);
        assert_eq!(diff.text.len(), PREVIEW_LIMIT);
        // Failures are still reported.
        let error = git
            .run_limited(dir.path(), &["diff", "missing-ref", "--"], PREVIEW_LIMIT)
            .unwrap_err();
        assert_eq!(error.code, "git_failed");
    }

    #[test]
    fn selected_commit_preserves_unchecked_staging_and_worktree() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        for name in ["selected.txt", "unchecked.txt"] {
            std::fs::write(dir.path().join(name), "base\n").unwrap();
        }
        git.mutate(
            path,
            request("stage", None, &["selected.txt", "unchecked.txt"]),
        )
        .unwrap();
        git.mutate(path, request("commit", Some("Base"), &[]))
            .unwrap();
        std::fs::write(dir.path().join("selected.txt"), "selected edit\n").unwrap();
        std::fs::write(dir.path().join("unchecked.txt"), "staged edit\n").unwrap();
        git.mutate(path, request("stage", None, &["unchecked.txt"]))
            .unwrap();
        std::fs::write(dir.path().join("unchecked.txt"), "unstaged edit\n").unwrap();
        git.mutate(
            path,
            request(
                "commit_selected",
                Some("Selected only\n\nDescription"),
                &["selected.txt"],
            ),
        )
        .unwrap();
        assert_eq!(
            git.text(dir.path(), &["show", "HEAD:selected.txt"])
                .unwrap(),
            "selected edit"
        );
        assert_eq!(
            git.text(dir.path(), &["show", "HEAD:unchecked.txt"])
                .unwrap(),
            "base"
        );
        assert_eq!(
            git.text(dir.path(), &["show", ":unchecked.txt"]).unwrap(),
            "staged edit"
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("unchecked.txt")).unwrap(),
            "unstaged edit\n"
        );
        let files = git.snapshot(path).unwrap().files;
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].index, "M");
        assert_eq!(files[0].worktree, "M");
    }

    #[test]
    fn selected_first_commit_and_rename_and_delete() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        std::fs::write(dir.path().join("first.txt"), "hello\n").unwrap();
        std::fs::write(dir.path().join("unchecked.txt"), "later\n").unwrap();
        git.mutate(
            path,
            request("commit_selected", Some("First"), &["first.txt"]),
        )
        .unwrap();
        assert!(git
            .run(dir.path(), &["show", "HEAD:unchecked.txt"])
            .is_err());
        git.run(dir.path(), &["mv", "first.txt", "renamed.txt"])
            .unwrap();
        git.mutate(
            path,
            request("commit_selected", Some("Rename"), &["renamed.txt"]),
        )
        .unwrap();
        assert!(git.run(dir.path(), &["show", "HEAD:first.txt"]).is_err());
        assert_eq!(
            git.text(dir.path(), &["show", "HEAD:renamed.txt"]).unwrap(),
            "hello"
        );
        std::fs::remove_file(dir.path().join("renamed.txt")).unwrap();
        git.mutate(
            path,
            request("commit_selected", Some("Delete"), &["renamed.txt"]),
        )
        .unwrap();
        assert!(git.run(dir.path(), &["show", "HEAD:renamed.txt"]).is_err());
        assert!(!dir.path().join(".git/index.lock").exists());
        assert_eq!(git.snapshot(path).unwrap().files[0].path, "unchecked.txt");
    }

    #[test]
    fn rejected_selected_commit_leaves_real_index_unchanged() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        std::fs::write(dir.path().join("file.txt"), "staged\n").unwrap();
        git.mutate(path, request("stage", None, &["file.txt"]))
            .unwrap();
        let original_index = std::fs::read(dir.path().join(".git/index")).unwrap();
        std::fs::write(dir.path().join("file.txt"), "unstaged\n").unwrap();
        let hook = dir.path().join(".git/hooks/pre-commit");
        std::fs::write(&hook, "#!/bin/sh\nexit 1\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        assert!(git
            .mutate(
                path,
                request("commit_selected", Some("Rejected"), &["file.txt"])
            )
            .is_err());
        assert_eq!(
            std::fs::read(dir.path().join(".git/index")).unwrap(),
            original_index
        );
        assert_eq!(
            git.text(dir.path(), &["show", ":file.txt"]).unwrap(),
            "staged"
        );
        assert!(!dir.path().join(".git/index.lock").exists());
        assert!(git.history(path, 20, None, None).unwrap().is_empty());

        // The same commit goes through when the user skips the hooks.
        let mut skipping = request("commit_selected", Some("Accepted"), &["file.txt"]);
        skipping.skip_hooks = true;
        git.mutate(path, skipping).unwrap();
        assert_eq!(git.history(path, 20, None, None).unwrap().len(), 1);
    }

    #[test]
    fn working_diff_combines_staged_and_unstaged_content_and_supports_first_commit() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        std::fs::write(dir.path().join("code.ts"), "const value = 1;\n").unwrap();
        git.mutate(path, request("stage", None, &["code.ts"]))
            .unwrap();
        assert!(git
            .diff(path, "code.ts", "working", None)
            .unwrap()
            .text
            .contains("+const value = 1;"));
        git.mutate(path, request("commit", Some("Base"), &[]))
            .unwrap();
        std::fs::write(dir.path().join("code.ts"), "const value = 2;\n").unwrap();
        git.mutate(path, request("stage", None, &["code.ts"]))
            .unwrap();
        std::fs::write(dir.path().join("code.ts"), "const value = 3;\n").unwrap();
        let diff = git.diff(path, "code.ts", "working", None).unwrap();
        assert!(diff.text.contains("-const value = 1;"));
        assert!(diff.text.contains("+const value = 3;"));
        assert!(git.diff(path, "../outside.ts", "working", None).is_err());
    }

    #[test]
    fn image_preview_reads_worktree_index_and_commit_versions() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let png = STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jv1cAAAAASUVORK5CYII=").unwrap();
        let data = |bytes: &[u8]| format!("data:image/png;base64,{}", STANDARD.encode(bytes));
        std::fs::write(dir.path().join("image.png"), &png).unwrap();
        let added = git
            .diff(path, "image.png", "untracked", None)
            .unwrap()
            .image
            .unwrap();
        assert!(added.before.is_none());
        assert_eq!(added.after, Some(data(&png)));
        git.mutate(
            path,
            request("commit_selected", Some("Image"), &["image.png"]),
        )
        .unwrap();
        let root_commit = git.history(path, 10, None, None).unwrap()[0].oid.clone();
        assert!(git
            .diff(path, "image.png", "commit", Some(&root_commit))
            .unwrap()
            .image
            .unwrap()
            .before
            .is_none());
        let mut staged = png.clone();
        staged.push(0);
        std::fs::write(dir.path().join("image.png"), &staged).unwrap();
        git.mutate(path, request("stage", None, &["image.png"]))
            .unwrap();
        let mut working = staged.clone();
        working.push(1);
        std::fs::write(dir.path().join("image.png"), &working).unwrap();
        let staged_preview = git
            .diff(path, "image.png", "staged", None)
            .unwrap()
            .image
            .unwrap();
        assert_eq!(staged_preview.before, Some(data(&png)));
        assert_eq!(staged_preview.after, Some(data(&staged)));
        let unstaged = git
            .diff(path, "image.png", "unstaged", None)
            .unwrap()
            .image
            .unwrap();
        assert_eq!(unstaged.before, Some(data(&staged)));
        assert_eq!(unstaged.after, Some(data(&working)));
        git.mutate(
            path,
            request("commit_selected", Some("Update image"), &["image.png"]),
        )
        .unwrap();
        let commit = git.history(path, 10, None, None).unwrap()[0].oid.clone();
        let historical = git
            .diff(path, "image.png", "commit", Some(&commit))
            .unwrap()
            .image
            .unwrap();
        assert_eq!(historical.before, Some(data(&png)));
        assert_eq!(historical.after, Some(data(&working)));
        std::fs::remove_file(dir.path().join("image.png")).unwrap();
        let removed = git
            .diff(path, "image.png", "working", None)
            .unwrap()
            .image
            .unwrap();
        assert_eq!(removed.before, Some(data(&working)));
        assert!(removed.after.is_none());
        std::fs::write(dir.path().join("large.png"), vec![0; 10_000_001]).unwrap();
        assert_eq!(
            git.diff(path, "large.png", "untracked", None)
                .err()
                .unwrap()
                .code,
            "image_too_large"
        );
    }
    #[test]
    fn annotated_tags_patches_and_content_search() {
        let (dir, git, first, second) = diverged("dog");
        let path = dir.path().to_str().unwrap();
        let mut tag = request("tag_create", Some("v1.0.0"), &[]);
        tag.target = Some("First release".into());
        tag.base = Some(second.clone());
        git.mutate(path, tag).unwrap();
        assert_eq!(
            git.text(dir.path(), &["cat-file", "-t", "refs/tags/v1.0.0"])
                .unwrap(),
            "tag"
        );
        assert_eq!(
            git.text(
                dir.path(),
                &["tag", "-l", "--format=%(contents:subject)", "v1.0.0"]
            )
            .unwrap(),
            "First release"
        );
        // Without a message the tag stays lightweight.
        git.mutate(path, request("tag_create", Some("light"), &[]))
            .unwrap();
        assert_eq!(
            git.text(dir.path(), &["cat-file", "-t", "refs/tags/light"])
                .unwrap(),
            "commit"
        );

        // Content search finds the commit that introduced the text, not messages.
        let found = git.search_history(path, "feature-b", true).unwrap();
        assert_eq!(
            found.iter().map(|c| c.oid.as_str()).collect::<Vec<_>>(),
            [second.as_str()]
        );
        assert!(git
            .search_history(path, "no such text", true)
            .unwrap()
            .is_empty());

        // A commit exported as a patch applies to the working files only.
        let patch = git.commit_patch(path, &second).unwrap();
        assert!(patch.contains("Subject: [PATCH] feature-b"));
        git.mutate(path, request("patch_apply", Some(&patch), &[]))
            .unwrap();
        assert_eq!(
            std::fs::read_to_string(dir.path().join("kitten")).unwrap(),
            "feature-b"
        );
        assert_eq!(
            git.text(dir.path(), &["diff", "--cached", "--name-only"])
                .unwrap(),
            ""
        );
        // Applying again fails as a whole, and garbage is refused.
        assert_eq!(
            git.mutate(path, request("patch_apply", Some(&patch), &[]))
                .unwrap_err()
                .code,
            "patch_failed"
        );
        assert!(git
            .mutate(path, request("patch_apply", Some("rm -rf /"), &[]))
            .is_err());
        let escape = "diff --git a/../x b/../x\nnew file mode 100644\n--- /dev/null\n+++ b/../x\n@@ -0,0 +1 @@\n+x\n";
        assert!(git
            .mutate(path, request("patch_apply", Some(escape), &[]))
            .is_err());
        assert!(!dir.path().parent().unwrap().join("x").exists());
        assert!(git.commit_patch(path, "nope").is_err());
        let _ = first;
    }
    #[test]
    fn cherry_picks_onto_another_branch_and_undoes_it_there() {
        let (dir, git, _, second) = diverged("dog");
        let path = dir.path().to_str().unwrap();
        let rev = |name: &str| git.text(dir.path(), &["rev-parse", name]).unwrap();
        git.run(dir.path(), &["branch", "release"]).unwrap();
        let main = rev("main");
        let pick = |target: &str| {
            let mut pick = request("cherry_pick", Some(&second), &[]);
            pick.target = Some(target.into());
            pick
        };
        // Only existing local branches, and never with tracked changes to carry along.
        assert_eq!(
            git.mutate(path, pick("missing")).unwrap_err().code,
            "invalid_ref"
        );
        std::fs::write(dir.path().join("dog"), "changed").unwrap();
        assert!(git.mutate(path, pick("release")).is_err());
        git.run(dir.path(), &["checkout", "--", "dog"]).unwrap();
        assert_eq!(git.snapshot(path).unwrap().branch, "main");

        git.mutate(path, pick("release")).unwrap();
        let snapshot = git.snapshot(path).unwrap();
        assert_eq!(snapshot.branch, "release");
        assert_eq!(
            git.text(dir.path(), &["log", "--format=%s", "-2", "release"])
                .unwrap(),
            "feature-b\nmain"
        );
        assert_eq!(rev("main"), main);

        // Undo moves the branch it went to back.
        let undo = snapshot.undo.unwrap();
        assert_eq!(undo.label, "cherry-pick");
        git.mutate(path, request("undo", Some(&undo.id), &[]))
            .unwrap();
        assert_eq!(rev("release"), main);

        // With a base, the branch is created there first; an existing name is refused.
        let fresh = |name: &str| {
            let mut pick = pick(name);
            pick.base = Some(main.clone());
            pick
        };
        assert!(git.mutate(path, fresh("main")).is_err());
        assert!(git.mutate(path, fresh("bad name")).is_err());
        git.mutate(path, fresh("hotfix")).unwrap();
        let snapshot = git.snapshot(path).unwrap();
        assert_eq!(snapshot.branch, "hotfix");
        assert_eq!(
            git.text(dir.path(), &["log", "--format=%s", "-2", "hotfix"])
                .unwrap(),
            "feature-b\nmain"
        );
        // Undo takes the new branch back to where it began.
        git.mutate(path, request("undo", Some(&snapshot.undo.unwrap().id), &[]))
            .unwrap();
        assert_eq!(rev("hotfix"), main);
    }
    #[test]
    fn cherry_picks_several_commits_and_undoes_the_last_operation() {
        let (dir, git, first, second) = diverged("dog");
        let path = dir.path().to_str().unwrap();
        let head = |git: &GitService| git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap();
        let before = head(&git);
        let mut pick = request("cherry_pick_many", None, &[]);
        pick.oids = vec![first.clone(), second.clone()];
        git.mutate(path, pick).unwrap();
        assert_eq!(
            git.text(dir.path(), &["log", "--format=%s", "-3"]).unwrap(),
            "feature-b\nfeature-a\nmain"
        );
        let mut twice = request("cherry_pick_many", None, &[]);
        twice.oids = vec![first.clone(), first.clone()];
        assert!(git.mutate(path, twice).is_err());

        // The pick can be undone, keeping local changes.
        let undo = git.snapshot(path).unwrap().undo.unwrap();
        assert_eq!(undo.label, "cherry-pick");
        std::fs::write(dir.path().join("notes"), "keep me").unwrap();
        assert_eq!(
            git.mutate(path, request("undo", Some("0"), &[]))
                .unwrap_err()
                .code,
            "stale_request"
        );
        git.mutate(path, request("undo", Some(&undo.id), &[]))
            .unwrap();
        assert_eq!(head(&git), before);
        assert!(dir.path().join("notes").exists());
        assert!(git.snapshot(path).unwrap().undo.is_none());

        // A deleted branch, and an annotated tag, come back as they were.
        let mut force = request("branch_delete", Some("feature"), &[]);
        force.force = true;
        git.mutate(path, force).unwrap();
        let undo = git.snapshot(path).unwrap().undo.unwrap();
        assert_eq!(undo.label, "deletion of branch feature");
        git.mutate(path, request("undo", Some(&undo.id), &[]))
            .unwrap();
        assert_eq!(
            git.text(dir.path(), &["rev-parse", "feature"]).unwrap(),
            second
        );
        git.run(dir.path(), &["tag", "-a", "v2", "-m", "Two"])
            .unwrap();
        let object = git
            .text(dir.path(), &["rev-parse", "refs/tags/v2"])
            .unwrap();
        git.mutate(path, request("tag_delete", Some("v2"), &[]))
            .unwrap();
        let undo = git.snapshot(path).unwrap().undo.unwrap();
        git.mutate(path, request("undo", Some(&undo.id), &[]))
            .unwrap();
        assert_eq!(
            git.text(dir.path(), &["rev-parse", "refs/tags/v2"])
                .unwrap(),
            object
        );

        // A merge that was then moved past (a new commit) can no longer be undone.
        git.mutate(path, request("merge", Some("feature"), &[]))
            .unwrap_or_default();
        if git.snapshot(path).unwrap().operation.is_none() {
            assert!(git.snapshot(path).unwrap().undo.is_some());
            git.mutate(path, request("stage", None, &["notes"]))
                .unwrap();
            git.mutate(path, request("commit", Some("notes"), &[]))
                .unwrap();
            assert!(git.snapshot(path).unwrap().undo.is_none());
        }

        // A reset can be undone (forward), and a pushed merge cannot.
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        git.run(
            dir.path(),
            &["remote", "add", "origin", remote.path().to_str().unwrap()],
        )
        .unwrap();
        let tip = head(&git);
        git.mutate(path, request("reset_to", Some(&before), &[]))
            .unwrap();
        let undo = git.snapshot(path).unwrap().undo.unwrap();
        git.mutate(path, request("undo", Some(&undo.id), &[]))
            .unwrap();
        assert_eq!(head(&git), tip);
        git.run(
            dir.path(),
            &["commit", "-qm", "staged leftovers", "--allow-empty"],
        )
        .unwrap();
        git.mutate(path, request("revert", Some(&second), &[]))
            .unwrap();
        git.run(dir.path(), &["push", "-q", "origin", "HEAD:main"])
            .unwrap();
        git.run(dir.path(), &["fetch", "-q", "origin"]).unwrap();
        let undo = git.snapshot(path).unwrap().undo.unwrap();
        assert_eq!(
            git.mutate(path, request("undo", Some(&undo.id), &[]))
                .unwrap_err()
                .code,
            "already_pushed"
        );
    }
    #[test]
    fn bisects_to_the_first_bad_commit() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        let mut oids = vec![];
        for n in 0..8 {
            std::fs::write(dir.path().join("n"), n.to_string()).unwrap();
            git.run(dir.path(), &["add", "n"]).unwrap();
            git.run(dir.path(), &["commit", "-qm", &format!("c{n}")])
                .unwrap();
            oids.push(git.text(dir.path(), &["rev-parse", "HEAD"]).unwrap());
        }
        // A tracked change blocks starting; good must be older than bad.
        std::fs::write(dir.path().join("n"), "dirty").unwrap();
        assert!(git
            .mutate(path, request("bisect_start", Some(&oids[0]), &[]))
            .is_err());
        git.run(dir.path(), &["checkout", "--", "n"]).unwrap();
        let mut backwards = request("bisect_start", Some(&oids[7]), &[]);
        backwards.base = Some(oids[0].clone());
        assert!(git.mutate(path, backwards).is_err());
        assert!(git.mutate(path, request("bisect_good", None, &[])).is_err());

        git.mutate(path, request("bisect_start", Some(&oids[0]), &[]))
            .unwrap();
        // The first bad commit is c5: values of 5 and up are "bad".
        for _ in 0..8 {
            let state = git.snapshot(path).unwrap().bisect.unwrap();
            if state.first_bad.is_some() {
                break;
            }
            let n: u32 = std::fs::read_to_string(dir.path().join("n"))
                .unwrap()
                .parse()
                .unwrap();
            let step = if n >= 5 { "bisect_bad" } else { "bisect_good" };
            git.mutate(path, request(step, None, &[])).unwrap();
        }
        let state = git.snapshot(path).unwrap().bisect.unwrap();
        assert_eq!(state.first_bad.as_deref(), Some(oids[5].as_str()));
        git.mutate(path, request("bisect_reset", None, &[]))
            .unwrap();
        let snapshot = git.snapshot(path).unwrap();
        assert!(snapshot.bisect.is_none());
        assert_eq!(snapshot.branch, "main");
    }
    /// History holding such a name opens on every system, including Windows.
    #[test]
    fn lists_commits_with_file_names_that_are_not_utf8() {
        let (dir, git) = repo();
        let input = |args: &[&str], data: &[u8]| {
            let output = git.run_with_input(dir.path(), args, data).unwrap();
            String::from_utf8(output).unwrap().trim().to_owned()
        };
        let blob = input(&["hash-object", "-w", "--stdin"], b"meow\n");
        let mut entry = format!("100644 blob {blob}\tcaf").into_bytes();
        entry.extend(b"\xE9.txt\0");
        let tree = input(&["mktree", "-z"], &entry);
        let commit = git
            .text(dir.path(), &["commit-tree", "-m", "odd name", &tree])
            .unwrap();
        let path = dir.path().to_str().unwrap();
        let details = git.details(path, &commit).unwrap();
        assert_eq!(paths::bytes(&details.files[0].path), b"caf\xE9.txt");
        assert_eq!(details.files[0].additions, Some(1));
        let diff = git.diff(path, &details.files[0].path, "commit", Some(&commit));
        if cfg!(unix) {
            assert!(diff.unwrap().text.contains("+meow"));
        } else {
            assert_eq!(diff.err().unwrap().code, "unsupported_filename");
        }
    }

    /// Linux file names are bytes: every working-file action must address them.
    #[cfg(target_os = "linux")]
    #[test]
    fn works_with_files_whose_names_are_not_utf8() {
        let (dir, git) = repo();
        git.run(dir.path(), &["config", "core.quotePath", "false"])
            .unwrap();
        let root = git.root(dir.path().to_str().unwrap()).unwrap();
        let path = root.to_str().unwrap();
        let file = paths::from_bytes(b"d\xFFr/caf\xE9.txt");
        let disk = paths::join(&root, &file);
        std::fs::create_dir(disk.parent().unwrap()).unwrap();
        let lines = |first: &str, last: &str| format!("{first}\n{}{last}\n", "same\n".repeat(20));
        std::fs::write(&disk, lines("one", "two")).unwrap();

        let names = || -> Vec<String> {
            let files = git.snapshot(path).unwrap().files;
            files.into_iter().map(|file| file.path).collect()
        };
        assert_eq!(names(), [file.clone()]);
        assert_eq!(git.snapshot(path).unwrap().files[0].additions, Some(22));
        let preview = git.diff(path, &file, "untracked", None).unwrap();
        assert!(preview.text.contains("one"));
        git.mutate(path, request("commit_selected", Some("add"), &[&file]))
            .unwrap();
        assert!(names().is_empty());

        // Commit the first hunk only, then discard the second.
        std::fs::write(&disk, lines("ONE", "TWO")).unwrap();
        let diff = git.diff(path, &file, "working", None).unwrap().text;
        let (_, hunks) = crate::selected_commit::split_hunks(&diff);
        assert_eq!(hunks.len(), 2);
        let mut partial = request("commit_selected", Some("part"), &[&file]);
        partial.hunks = vec![crate::selected_commit::HunkExclusion {
            path: file.clone(),
            exclude: vec![hunks[1].clone()],
            lines: vec![],
        }];
        git.mutate(path, partial).unwrap();
        assert_eq!(names(), [file.clone()]);
        git.mutate(path, request("discard_file", None, &[&file]))
            .unwrap();
        assert_eq!(std::fs::read_to_string(&disk).unwrap(), lines("ONE", "two"));
        assert_eq!(git.blame(path, &file, None).unwrap().lines.len(), 22);
        assert_eq!(git.history(path, 10, None, Some(&file)).unwrap().len(), 2);

        // Ignoring writes the name's real bytes.
        let other = paths::from_bytes(b"log\xE9");
        std::fs::write(paths::join(&root, &other), "x").unwrap();
        git.mutate(path, request("ignore_file", None, &[&other]))
            .unwrap();
        assert_eq!(names(), [".gitignore"]);
        let ignored = std::fs::read(root.join(".gitignore")).unwrap();
        assert_eq!(ignored, b"/log\xE9\n");
    }

    #[test]
    fn blames_earlier_versions_across_a_rename() {
        let (dir, git) = repo();
        let (root, path) = (dir.path(), dir.path().to_str().unwrap());
        let commit = |message: &str| {
            git.run(root, &["add", "-A"]).unwrap();
            git.run(root, &["commit", "-m", message]).unwrap();
            git.text(root, &["rev-parse", "HEAD"]).unwrap()
        };
        std::fs::write(root.join("old name"), "1\n2\n3\n4\n5\n").unwrap();
        let first = commit("first");
        std::fs::rename(root.join("old name"), root.join("new")).unwrap();
        std::fs::write(root.join("new"), "1\n2\n3\n4\nfive\n").unwrap();
        let second = commit("second");
        std::fs::write(root.join("new"), "1\n2\n3\n4\nFIVE\n").unwrap();

        let now = git.blame(path, "new", None).unwrap();
        let step = |blame: &Blame| {
            let previous = blame.commits[&blame.lines[4].oid].previous.as_ref();
            previous.map(|version| (version.oid.clone(), version.file.clone()))
        };
        assert_eq!(step(&now), Some((second.clone(), "new".into())));
        let before = git.blame(path, "new", Some(&second)).unwrap();
        assert_eq!(before.lines[4].text, "five");
        assert_eq!(step(&before), Some((first.clone(), "old name".into())));
        let start = git.blame(path, "old name", Some(&first)).unwrap();
        assert_eq!(start.lines[4].text, "5");
        assert_eq!(step(&start), None);
        assert!(git.blame(path, "new", Some(&first)).is_err());
        assert!(git.blame(path, "new", Some("HEAD")).is_err());
        assert_eq!(
            git.root("/no/such/folder").unwrap_err().code,
            "missing_folder"
        );
    }

    #[test]
    fn blame_passes_over_the_listed_formatting_commits() {
        let (dir, git) = repo();
        let (root, path) = (dir.path(), dir.path().to_str().unwrap());
        let commit = |text: &str| {
            std::fs::write(root.join("cat"), text).unwrap();
            git.run(root, &["add", "cat"]).unwrap();
            git.run(root, &["commit", "-m", "cat"]).unwrap();
            git.text(root, &["rev-parse", "HEAD"]).unwrap()
        };
        let written = commit("meow(1)\npurr(2)\n");
        let formatted = commit("meow( 1 )\npurr( 2 )\n");
        let owner = || {
            let blame = git.blame(path, "cat", None).unwrap();
            (blame.ignoring, blame.lines[0].oid.clone())
        };
        assert_eq!(owner(), (false, formatted.clone()));
        let list = root.join(IGNORE_REVS);
        std::fs::write(&list, format!("# Formatting\n{formatted}\n")).unwrap();
        assert_eq!(owner(), (true, written));
        // A list Git cannot read is left out.
        std::fs::write(&list, "not a commit\n").unwrap();
        assert_eq!(owner(), (false, formatted));
    }

    #[test]
    fn restores_a_file_from_a_commit_without_touching_staging() {
        let (dir, git) = repo();
        let (root, path) = (dir.path(), dir.path().to_str().unwrap());
        let commit = |message: &str| {
            git.run(root, &["add", "-A"]).unwrap();
            git.run(root, &["commit", "-m", message]).unwrap();
            git.text(root, &["rev-parse", "HEAD"]).unwrap()
        };
        std::fs::create_dir(root.join("deep")).unwrap();
        std::fs::write(root.join("deep/cat[1]"), "first").unwrap();
        std::fs::write(root.join("cat"), "first").unwrap();
        let first = commit("first");
        std::fs::remove_dir_all(root.join("deep")).unwrap();
        std::fs::write(root.join("cat"), "second").unwrap();
        commit("second");
        std::fs::write(root.join("cat"), "staged").unwrap();
        git.run(root, &["add", "cat"]).unwrap();
        std::fs::write(root.join("cat"), "unsaved restore work").unwrap();
        let restore = |file: &str, oid: &str| {
            let mut request = request("file_restore", Some(file), &[]);
            request.base = Some(oid.into());
            git.mutate(path, request)
        };
        restore("cat", &first).unwrap();
        assert_eq!(std::fs::read_to_string(root.join("cat")).unwrap(), "first");
        assert_eq!(git.text(root, &["show", ":cat"]).unwrap(), "staged");
        let trash = git.trash_dir.lock().unwrap().clone().unwrap();
        assert!(std::fs::read_dir(trash).unwrap().any(|entry| {
            std::fs::read_to_string(entry.unwrap().path())
                .is_ok_and(|text| text == "unsaved restore work")
        }));
        // Again, there is nothing to do.
        assert!(restore("cat", &first).is_err());
        // A deleted file comes back, with its folder.
        restore("deep/cat[1]", &first).unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("deep/cat[1]")).unwrap(),
            "first"
        );
        for file in ["missing", "deep", "../cat", ".git/config"] {
            assert!(restore(file, &first).is_err(), "{file}");
        }
        assert!(restore("cat", "HEAD").is_err());
    }

    #[test]
    fn deletes_merged_branches_only_at_the_expected_commit() {
        let (dir, git) = repo();
        let (root, path) = (dir.path(), dir.path().to_str().unwrap());
        let remote = tempfile::tempdir().unwrap();
        git.run(remote.path(), &["init", "--bare"]).unwrap();
        let tip = || git.text(root, &["rev-parse", "HEAD"]).unwrap();
        git.run(root, &["commit", "--allow-empty", "-m", "base"])
            .unwrap();
        let base = tip();
        git.run(root, &["switch", "-c", "topic"]).unwrap();
        git.run(root, &["commit", "--allow-empty", "-m", "work"])
            .unwrap();
        let work = tip();
        git.run(
            root,
            &["remote", "add", "origin", remote.path().to_str().unwrap()],
        )
        .unwrap();
        git.run(root, &["push", "-u", "origin", "topic"]).unwrap();
        git.run(root, &["switch", "main"]).unwrap();
        let delete = |action: &str, value: &str, oid: &str| {
            let mut request = request(action, Some(value), &[]);
            request.base = Some(oid.into());
            request.force = action == "branch_delete";
            git.mutate(path, request)
        };
        let tracking = "refs/remotes/origin/topic";
        assert_eq!(
            delete("branch_delete", "topic", &base).unwrap_err().code,
            "stale_request"
        );
        assert!(delete("remote_branch_delete", tracking, &base).is_err());
        assert!(git
            .run(
                remote.path(),
                &["rev-parse", "--verify", "refs/heads/topic"]
            )
            .is_ok());
        delete("branch_delete", "topic", &work).unwrap();
        delete("remote_branch_delete", tracking, &work).unwrap();
        assert!(git
            .run(
                remote.path(),
                &["rev-parse", "--verify", "refs/heads/topic"]
            )
            .is_err());
        assert_eq!(git.snapshot(path).unwrap().references.len(), 1);
    }

    #[test]
    fn discarded_files_go_to_the_trash() {
        let (dir, git) = repo();
        let path = dir.path().to_str().unwrap();
        std::fs::write(dir.path().join("tracked"), "one").unwrap();
        git.run(dir.path(), &["add", "tracked"]).unwrap();
        git.run(dir.path(), &["commit", "-qm", "one"]).unwrap();
        std::fs::write(dir.path().join("tracked"), "edited work").unwrap();
        std::fs::write(dir.path().join("new"), "new work").unwrap();
        let trash = git.trash_dir.lock().unwrap().clone().unwrap();
        let trashed = || {
            std::fs::read_dir(&trash)
                .unwrap()
                .filter_map(|entry| std::fs::read_to_string(entry.unwrap().path()).ok())
                .collect::<Vec<_>>()
        };
        git.mutate(path, request("discard_file", None, &["tracked", "new"]))
            .unwrap();
        assert_eq!(
            std::fs::read_to_string(dir.path().join("tracked")).unwrap(),
            "one"
        );
        assert!(!dir.path().join("new").exists());
        let saved = trashed();
        assert!(saved.contains(&"edited work".to_string()));
        assert!(saved.contains(&"new work".to_string()));
    }
}
