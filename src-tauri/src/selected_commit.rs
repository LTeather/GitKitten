//! Commit checkbox selections without disturbing unchecked staging or the worktree.
use crate::git::{io_error, AppError, GitService, Result, Snapshot};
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

/// The caller already holds GitKitten's per-repository mutation lock.
pub fn commit(
    git: &GitService,
    root: &Path,
    snapshot: &Snapshot,
    message: &str,
    paths: &[String],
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
    for path in paths {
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
            }
        }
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
    let mut add = vec!["add", "--"];
    add.extend(selected.iter().map(String::as_str));
    git.run_with_index(root, &add, Some(&selected_index))?;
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
