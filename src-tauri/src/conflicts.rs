//! Read and resolve conflicted files. Writes stay inside the repository and are
//! refused if the file changed on disk after the editor loaded it.
use crate::git::{io_error, validate_file_path, AppError, GitService, Mutation, Result, Snapshot};
use crate::paths;
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
};

const LIMIT: u64 = 2_000_000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictFile {
    /// Worktree text with conflict markers; `None` when missing, binary or too large.
    pub text: Option<String>,
    pub binary: bool,
    pub too_large: bool,
    /// Whether the current (stage 2) and incoming (stage 3) versions exist.
    /// A missing side means that side deleted the file.
    pub ours: bool,
    pub theirs: bool,
    pub versions: ConflictVersions,
}

#[derive(Debug, Serialize)]
pub struct ConflictVersions {
    pub base: Option<String>,
    pub current: Option<String>,
    pub incoming: Option<String>,
}

fn stage_text(git: &GitService, root: &Path, file: &str, stage: u8) -> Option<String> {
    let object = format!(":{stage}:{file}");
    let size = git
        .text(root, &["cat-file", "-s", &object])
        .ok()?
        .trim()
        .parse::<u64>()
        .ok()?;
    if size > LIMIT {
        return None;
    }
    let text = String::from_utf8(git.run(root, &["cat-file", "blob", &object]).ok()?).ok()?;
    (!text.contains('\0')).then_some(text)
}

/// Unmerged index stages for one path (1 base, 2 ours, 3 theirs).
fn stages(git: &GitService, root: &Path, file: &str) -> Result<Vec<u8>> {
    let literal = format!(":(literal){file}");
    let output = git.run(root, &["ls-files", "-u", "-z", "--", &literal])?;
    Ok(output
        .split(|b| *b == 0)
        .filter_map(|entry| {
            let entry = paths::from_bytes(entry);
            let (meta, path) = entry.split_once('\t')?;
            (path == file).then(|| meta.rsplit(' ').next()?.parse().ok())?
        })
        .collect())
}

/// Resolve `file` to a worktree path whose parent directory is inside `root`
/// and which is not itself a symbolic link.
fn worktree_path(root: &Path, file: &str) -> Result<PathBuf> {
    validate_file_path(file)?;
    let target = paths::join(root, file);
    let parent = target
        .parent()
        .and_then(|parent| fs::canonicalize(parent).ok())
        .ok_or_else(|| AppError::new("invalid_path", "Choose a file inside the repository."))?;
    if !parent.starts_with(root) {
        return Err(AppError::new(
            "invalid_path",
            "Choose a file inside the repository.",
        ));
    }
    if fs::symlink_metadata(&target).is_ok_and(|meta| meta.file_type().is_symlink()) {
        return Err(AppError::new(
            "unsupported_conflict",
            "Symbolic link conflicts must be resolved in your terminal.",
        ));
    }
    Ok(target)
}

pub fn read(git: &GitService, path: &str, file: &str) -> Result<ConflictFile> {
    let root = git.root(path)?;
    let lock = git.lock_for(&root)?;
    let _guard = lock.lock().map_err(io_error)?;
    let target = worktree_path(&root, file)?;
    let stages = stages(git, &root, file)?;
    if stages.is_empty() {
        return Err(AppError::new(
            "not_conflicted",
            format!("{file} is no longer conflicted."),
        ));
    }
    let mut result = ConflictFile {
        text: None,
        binary: false,
        too_large: false,
        ours: stages.contains(&2),
        theirs: stages.contains(&3),
        versions: ConflictVersions {
            base: stage_text(git, &root, file, 1),
            current: stage_text(git, &root, file, 2),
            incoming: stage_text(git, &root, file, 3),
        },
    };
    match fs::metadata(&target) {
        Ok(meta) if meta.len() > LIMIT => result.too_large = true,
        Ok(meta) if meta.is_file() => {
            let bytes = fs::read(&target).map_err(io_error)?;
            match String::from_utf8(bytes) {
                Ok(text) if !text.contains('\0') => result.text = Some(text),
                _ => result.binary = true,
            }
        }
        Ok(_) => result.binary = true,
        Err(_) => {}
    }
    Ok(result)
}

/// `conflict_resolve` writes `value` and stages it; `conflict_take` keeps the
/// whole `ours` or `theirs` version (removing the file if that side deleted it).
/// The caller holds the repository mutation lock.
pub fn resolve(
    git: &GitService,
    root: &Path,
    snapshot: &Snapshot,
    request: &Mutation,
) -> Result<String> {
    let [file] = request.paths.as_slice() else {
        return Err(AppError::new(
            "invalid_request",
            "Choose one conflicted file.",
        ));
    };
    let target = worktree_path(root, file)?;
    if !snapshot
        .files
        .iter()
        .any(|change| change.path == *file && change.conflicted())
    {
        return Err(AppError::new(
            "not_conflicted",
            format!("{file} is no longer conflicted."),
        ));
    }
    let literal = format!(":(literal){file}");
    if request.action == "conflict_resolve" {
        let content = request
            .value
            .as_deref()
            .ok_or_else(|| AppError::new("invalid_request", "Resolved content is required."))?;
        if content.len() as u64 > LIMIT {
            return Err(AppError::new(
                "invalid_request",
                "Resolved files over 2 MB must be edited in your editor.",
            ));
        }
        let expected = request.expected.as_deref().ok_or_else(|| {
            AppError::new("invalid_request", "The loaded file contents are required.")
        })?;
        let current = fs::read(&target).unwrap_or_default();
        if current != expected.as_bytes() {
            return Err(AppError::new(
                "stale_conflict",
                format!("{file} changed on disk since it was opened. Reopen it and try again."),
            ));
        }
        fs::write(&target, content).map_err(io_error)?;
        git.run(root, &["add", "--", &literal])?;
        return Ok(String::new());
    }
    let (flag, stage) = match request.value.as_deref() {
        Some("ours") => ("--ours", 2),
        Some("theirs") => ("--theirs", 3),
        _ => {
            return Err(AppError::new(
                "invalid_request",
                "Choose the current or incoming version.",
            ))
        }
    };
    if stages(git, root, file)?.contains(&stage) {
        git.run(root, &["checkout", flag, "--", &literal])?;
        git.run(root, &["add", "--", &literal])?;
    } else {
        git.run(root, &["rm", "--quiet", "--", &literal])?;
    }
    Ok(String::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(action: &str, value: Option<&str>, file: &str, expected: Option<&str>) -> Mutation {
        Mutation {
            action: action.into(),
            value: value.map(str::to_owned),
            paths: vec![file.into()],
            force: false,
            hunks: vec![],
            expected: expected.map(str::to_owned),
            base: None,
            changes: None,
            target: None,
            amend: false,
            tags: vec![],
            plan: vec![],
            ..Default::default()
        }
    }

    /// `cat` conflicts (main vs feature); `gone` is modified on main and deleted on feature.
    fn conflicted() -> (tempfile::TempDir, GitService, String) {
        let dir = tempfile::tempdir().unwrap();
        let git = GitService::new("git".into());
        let run = |args: &[&str]| git.run(dir.path(), args).unwrap();
        run(&["init", "-b", "main"]);
        run(&["config", "user.name", "Test User"]);
        run(&["config", "user.email", "test@example.com"]);
        run(&["config", "merge.conflictStyle", "merge"]);
        run(&["config", "core.autocrlf", "false"]);
        let write = |file: &str, text: &str| fs::write(dir.path().join(file), text).unwrap();
        write("cat", "one\nbase\nthree\n");
        write("gone", "keep me\n");
        run(&["add", "."]);
        run(&["commit", "-m", "base"]);
        run(&["switch", "-c", "feature"]);
        write("cat", "one\nfeature\nthree\n");
        run(&["rm", "--quiet", "gone"]);
        run(&["commit", "-am", "feature"]);
        run(&["switch", "main"]);
        write("cat", "one\nmain\nthree\n");
        write("gone", "changed on main\n");
        run(&["commit", "-am", "main"]);
        assert!(git.run(dir.path(), &["merge", "feature"]).is_err());
        let path = dir.path().to_str().unwrap().to_owned();
        (dir, git, path)
    }

    #[test]
    fn reads_markers_and_saves_only_unchanged_files() {
        let (dir, git, path) = conflicted();
        let root = git.root(&path).unwrap();
        let file = read(&git, &path, "cat").unwrap();
        let text = file.text.unwrap();
        assert!(text.contains("<<<<<<< HEAD\nmain\n=======\nfeature\n>>>>>>> feature\n"));
        assert!(file.ours && file.theirs && !file.binary);
        assert_eq!(file.versions.base.as_deref(), Some("one\nbase\nthree\n"));
        assert_eq!(file.versions.current.as_deref(), Some("one\nmain\nthree\n"));
        assert_eq!(
            file.versions.incoming.as_deref(),
            Some("one\nfeature\nthree\n")
        );

        let resolved = "one\nmain and feature\nthree\n";
        let snapshot = git.snapshot(&path).unwrap();
        let stale = request("conflict_resolve", Some(resolved), "cat", Some("old"));
        let error = resolve(&git, &root, &snapshot, &stale).unwrap_err();
        assert_eq!(error.code, "stale_conflict");
        assert!(resolve(
            &git,
            &root,
            &snapshot,
            &request("conflict_resolve", Some(resolved), "cat", None)
        )
        .is_err());
        let save = request("conflict_resolve", Some(resolved), "cat", Some(&text));
        resolve(&git, &root, &snapshot, &save).unwrap();
        assert_eq!(
            fs::read_to_string(dir.path().join("cat")).unwrap(),
            resolved
        );
        let snapshot = git.snapshot(&path).unwrap();
        let cat = snapshot.files.iter().find(|f| f.path == "cat").unwrap();
        assert!(!cat.conflicted());
        assert!(read(&git, &path, "cat").is_err());
        // Resolving again is refused: the file is no longer conflicted.
        assert!(resolve(&git, &root, &snapshot, &save).is_err());
    }

    #[test]
    fn takes_a_whole_side_including_deletions() {
        let (dir, git, path) = conflicted();
        let root = git.root(&path).unwrap();
        let snapshot = git.snapshot(&path).unwrap();
        resolve(
            &git,
            &root,
            &snapshot,
            &request("conflict_take", Some("theirs"), "cat", None),
        )
        .unwrap();
        assert_eq!(
            fs::read_to_string(dir.path().join("cat")).unwrap(),
            "one\nfeature\nthree\n"
        );

        let gone = read(&git, &path, "gone").unwrap();
        assert!(gone.ours && !gone.theirs);
        let snapshot = git.snapshot(&path).unwrap();
        assert!(resolve(
            &git,
            &root,
            &snapshot,
            &request("conflict_take", Some("both"), "gone", None)
        )
        .is_err());
        resolve(
            &git,
            &root,
            &snapshot,
            &request("conflict_take", Some("theirs"), "gone", None),
        )
        .unwrap();
        assert!(!dir.path().join("gone").exists());
        let snapshot = git.snapshot(&path).unwrap();
        assert!(!snapshot.files.iter().any(|f| f.conflicted()));
        git.mutate(&path, request("merge_continue", None, "", None))
            .unwrap();
        assert!(git.snapshot(&path).unwrap().operation.is_none());
    }

    #[test]
    fn keeping_the_current_side_of_a_deleted_file_restores_it() {
        let (dir, git, path) = conflicted();
        let root = git.root(&path).unwrap();
        let snapshot = git.snapshot(&path).unwrap();
        resolve(
            &git,
            &root,
            &snapshot,
            &request("conflict_take", Some("ours"), "gone", None),
        )
        .unwrap();
        assert_eq!(
            fs::read_to_string(dir.path().join("gone")).unwrap(),
            "changed on main\n"
        );
    }

    #[test]
    fn rejects_paths_outside_the_repository_and_clean_files() {
        let (dir, git, path) = conflicted();
        let root = git.root(&path).unwrap();
        let snapshot = git.snapshot(&path).unwrap();
        for file in ["../cat", "/etc/passwd", ""] {
            assert!(read(&git, &path, file).is_err());
            let save = request("conflict_resolve", Some("x"), file, Some(""));
            assert!(resolve(&git, &root, &snapshot, &save).is_err());
        }
        fs::write(dir.path().join("clean"), "clean\n").unwrap();
        let save = request("conflict_resolve", Some("x"), "clean", Some("clean\n"));
        assert_eq!(
            resolve(&git, &root, &snapshot, &save).unwrap_err().code,
            "not_conflicted"
        );
        let mut two = request("conflict_take", Some("ours"), "cat", None);
        two.paths.push("gone".into());
        assert!(resolve(&git, &root, &snapshot, &two).is_err());
    }
}
