//! Commit checkbox selections without disturbing unchecked staging or the worktree.
use crate::git::{io_error, AppError, GitService, Result, Snapshot};
use serde::Deserialize;
use std::{
    collections::HashSet,
    fs::{self, File, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
};

struct IndexLock {
    path: PathBuf,
    file: Option<File>,
    owned: bool,
}
impl IndexLock {
    fn acquire(index: &Path) -> Result<Self> {
        let mut name = index.as_os_str().to_owned();
        name.push(".lock");
        let path = PathBuf::from(name);
        let file = OpenOptions::new().write(true).create_new(true).open(&path)
            .map_err(|error| AppError::new("index_locked", format!("Unable to lock the Git index. Finish any other Git operation and retry: {error}")))?;
        Ok(Self {
            path,
            file: Some(file),
            owned: true,
        })
    }
    fn install(&mut self, prepared: &Path, destination: &Path) -> Result<()> {
        let mut file = self
            .file
            .take()
            .ok_or_else(|| AppError::new("index_locked", "Index lock was already closed."))?;
        file.write_all(&fs::read(prepared).map_err(io_error)?)
            .map_err(io_error)?;
        file.sync_all().map_err(io_error)?;
        drop(file);
        fs::rename(&self.path, destination).map_err(io_error)?;
        self.owned = false;
        Ok(())
    }
}
impl Drop for IndexLock {
    fn drop(&mut self) {
        self.file.take();
        if self.owned {
            let _ = fs::remove_file(&self.path);
        }
    }
}

/// Hunks of one selected file to leave out of the commit. Each entry is the
/// exact hunk text (from its `@@` line) that the user saw in the working diff.
#[derive(Deserialize)]
pub struct HunkExclusion {
    pub path: String,
    pub exclude: Vec<String>,
}

/// Split a unified diff into its file header and hunks. Hunk text runs from an
/// `@@` line up to the next one, joined with `\n`, matching `splitHunks` in diff.ts.
pub fn split_hunks(text: &str) -> (String, Vec<String>) {
    let mut lines: Vec<&str> = text.split('\n').collect();
    if lines.last() == Some(&"") {
        lines.pop();
    }
    let mut header = vec![];
    let mut hunks: Vec<Vec<&str>> = vec![];
    for line in lines {
        if line.starts_with("@@ ") {
            hunks.push(vec![line]);
        } else if let Some(hunk) = hunks.last_mut() {
            hunk.push(line);
        } else {
            header.push(line);
        }
    }
    (
        header.join("\n"),
        hunks.into_iter().map(|hunk| hunk.join("\n")).collect(),
    )
}

/// Build a patch of `path`'s HEAD-to-worktree changes without the excluded hunks.
/// Returns `None` when nothing is excluded, so the whole file can be added.
fn partial_patch(
    git: &GitService,
    root: &Path,
    path: &str,
    exclude: &[String],
) -> Result<Option<String>> {
    if exclude.is_empty() {
        return Ok(None);
    }
    let stale = || {
        AppError::new(
            "stale_selection",
            format!("{path} changed since you chose its hunks. Review the file and try again."),
        )
    };
    let literal = format!(":(literal){path}");
    let bytes = git.run(
        root,
        &[
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--no-renames",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            "HEAD",
            "--",
            &literal,
        ],
    )?;
    let text = std::str::from_utf8(&bytes).map_err(|_| stale())?;
    let (header, hunks) = split_hunks(text);
    if hunks.len() < 2
        || header.lines().any(|line| {
            line.starts_with("new file mode")
                || line.starts_with("deleted file mode")
                || line.starts_with("Binary files ")
        })
    {
        return Err(AppError::new(
            "invalid_request",
            format!("{path} cannot be committed in parts. Select the whole file."),
        ));
    }
    if exclude.iter().any(|hunk| !hunks.contains(hunk)) {
        return Err(stale());
    }
    let kept: Vec<&String> = hunks
        .iter()
        .filter(|hunk| !exclude.contains(hunk))
        .collect();
    if kept.is_empty() {
        return Err(AppError::new(
            "invalid_request",
            format!("Choose at least one change in {path}, or leave the file out."),
        ));
    }
    let mut patch = header;
    for hunk in kept {
        patch.push('\n');
        patch.push_str(hunk);
    }
    patch.push('\n');
    Ok(Some(patch))
}

/// The caller already holds GitKitten's per-repository mutation lock.
pub fn commit(
    git: &GitService,
    root: &Path,
    snapshot: &Snapshot,
    message: &str,
    paths: &[String],
    exclusions: &[HunkExclusion],
) -> Result<String> {
    if message.trim().is_empty() || paths.is_empty() {
        return Err(AppError::new(
            "invalid_request",
            "Enter a summary and select at least one file.",
        ));
    }
    if snapshot.files.iter().any(|file| file.conflicted()) {
        return Err(AppError::new(
            "conflicts",
            "Resolve all conflicts before committing.",
        ));
    }
    let mut seen = HashSet::new();
    let mut selected = vec![];
    let mut whole = vec![];
    let mut patches = vec![];
    for exclusion in exclusions {
        let partial = snapshot
            .files
            .iter()
            .find(|file| file.path == exclusion.path);
        if !paths.contains(&exclusion.path)
            || partial.is_none_or(|file| file.original_path.is_some() || file.index == "?")
        {
            return Err(AppError::new(
                "invalid_request",
                format!("{} cannot be committed in parts.", exclusion.path),
            ));
        }
    }
    for path in paths {
        let exclude = exclusions
            .iter()
            .find(|exclusion| exclusion.path == *path)
            .map_or(&[][..], |exclusion| &exclusion.exclude[..]);
        let patch = partial_patch(git, root, path, exclude)?;
        let file = snapshot
            .files
            .iter()
            .find(|file| file.path == *path)
            .ok_or_else(|| {
                AppError::new(
                    "stale_selection",
                    "A selected file is no longer in the change list. Refresh and retry.",
                )
            })?;
        for path in std::iter::once(&file.path).chain(file.original_path.iter()) {
            if seen.insert(path.clone()) {
                selected.push(format!(":(literal){path}"));
                if patch.is_none() {
                    whole.push(format!(":(literal){path}"));
                }
            }
        }
        patches.extend(patch);
    }
    let git_dir = git.text(root, &["rev-parse", "--absolute-git-dir"])?;
    let index = PathBuf::from(git.text(
        root,
        &["rev-parse", "--path-format=absolute", "--git-path", "index"],
    )?);
    let mut lock = IndexLock::acquire(&index)?;
    let temporary = tempfile::Builder::new()
        .prefix("gitkitten-commit-")
        .tempdir_in(git_dir)
        .map_err(io_error)?;
    let selected_index = temporary.path().join("selected-index");
    let preserved_index = temporary.path().join("preserved-index");
    if index.exists() {
        fs::copy(&index, &preserved_index).map_err(io_error)?;
    } else {
        git.run_with_index(root, &["read-tree", "--empty"], Some(&preserved_index))?;
    }

    if git
        .run(root, &["rev-parse", "--verify", "HEAD^{commit}"])
        .is_ok()
    {
        git.run_with_index(root, &["read-tree", "HEAD"], Some(&selected_index))?;
    } else {
        git.run_with_index(root, &["read-tree", "--empty"], Some(&selected_index))?;
    }
    if !whole.is_empty() {
        let mut add = vec!["add", "--"];
        add.extend(whole.iter().map(String::as_str));
        git.run_with_index(root, &add, Some(&selected_index))?;
    }
    for (number, patch) in patches.iter().enumerate() {
        let file = temporary.path().join(format!("partial-{number}.patch"));
        fs::write(&file, patch).map_err(io_error)?;
        let file = file.to_string_lossy();
        git.run_with_index(
            root,
            &["apply", "--cached", "--whitespace=nowarn", &file],
            Some(&selected_index),
        )?;
    }
    let output = git.run_with_index(
        root,
        &["-c", "core.editor=true", "commit", "-m", message],
        Some(&selected_index),
    )?;

    // HEAD now contains only the chosen files. Update those paths in the saved
    // real index, leaving every unchecked index entry at its original contents.
    let mut reconcile = || -> Result<()> {
        let mut reset = vec!["reset", "--quiet", "HEAD", "--"];
        reset.extend(selected.iter().map(String::as_str));
        git.run_with_index(root, &reset, Some(&preserved_index))?;
        lock.install(&preserved_index, &index)
    };
    if let Err(error) = reconcile() {
        let oid = git
            .text(root, &["rev-parse", "--short", "HEAD"])
            .unwrap_or_default();
        return Err(AppError::new("commit_index_refresh", format!("Commit {oid} was created, but its index could not be refreshed: {}. Refresh the repository before retrying; do not create the commit again.", error.message)));
    }
    Ok(String::from_utf8_lossy(&output).trim_end().into())
}
