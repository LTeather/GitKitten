use crate::git::{io_error, validate_file_path, AppError, GitService, Result, Snapshot};
use std::{
    fs,
    path::{Path, PathBuf},
};

fn target(root: &Path, file: &str) -> Result<PathBuf> {
    validate_file_path(file)?;
    if Path::new(file).components().any(|part| {
        part.as_os_str()
            .to_string_lossy()
            .eq_ignore_ascii_case(".git")
    }) {
        return Err(AppError::new("invalid_path", "Choose a working file."));
    }
    let path = root.join(file);
    let parent = path
        .parent()
        .and_then(|p| fs::canonicalize(p).ok())
        .ok_or_else(|| AppError::new("invalid_path", "Choose a file inside the repository."))?;
    if !parent.starts_with(root)
        || fs::symlink_metadata(&path).is_ok_and(|m| m.file_type().is_symlink())
    {
        return Err(AppError::new(
            "invalid_path",
            "Choose a regular file inside the repository.",
        ));
    }
    Ok(path)
}

pub fn open_file(git: &GitService, path: &str, file: &str, action: &str) -> Result<()> {
    let root = git.root(path)?;
    let file = target(&root, file)?;
    if !file.is_file() {
        return Err(AppError::new(
            "invalid_path",
            "This file is no longer available.",
        ));
    }
    match action {
        "open" => open::that(&file).map_err(io_error),
        "editor" => {
            let file_url = url::Url::from_file_path(&file)
                .map_err(|_| AppError::new("invalid_path", "Invalid file path"))?;
            open::that(format!("vscode://file{}", file_url.path())).map_err(io_error)
        }
        "reveal" => {
            #[cfg(target_os = "windows")]
            {
                std::process::Command::new("explorer.exe")
                    .arg(format!("/select,{}", file.display()))
                    .spawn()
                    .map_err(io_error)?;
            }
            #[cfg(target_os = "macos")]
            {
                std::process::Command::new("open")
                    .arg("-R")
                    .arg(&file)
                    .spawn()
                    .map_err(io_error)?;
            }
            #[cfg(not(any(target_os = "windows", target_os = "macos")))]
            {
                open::that(file.parent().unwrap()).map_err(io_error)?;
            }
            Ok(())
        }
        _ => Err(AppError::new("invalid_request", "Unsupported file action.")),
    }
}

pub fn mutate_many(
    git: &GitService,
    root: &Path,
    snapshot: &Snapshot,
    action: &str,
    files: &[String],
) -> Result<String> {
    if files.is_empty() {
        return Err(AppError::new(
            "invalid_request",
            "Choose at least one changed file.",
        ));
    }
    // Validate the whole selection before any file is changed.
    for file in files {
        let change = snapshot
            .files
            .iter()
            .find(|change| change.path == *file)
            .ok_or_else(|| AppError::new("invalid_path", "Choose a changed file."))?;
        target(root, file)?;
        if action == "discard_file" && (change.conflicted() || change.original_path.is_some()) {
            return Err(AppError::new(
                "invalid_request",
                "Resolve conflicts or renamed files explicitly.",
            ));
        }
    }
    if files.len() > 1 && !matches!(action, "discard_file" | "ignore_file") {
        return Err(AppError::new(
            "invalid_request",
            "Choose one folder or extension.",
        ));
    }
    for file in files {
        mutate(git, root, snapshot, action, file)?;
    }
    Ok(String::new())
}

pub fn mutate(
    git: &GitService,
    root: &Path,
    snapshot: &Snapshot,
    action: &str,
    file: &str,
) -> Result<String> {
    let change = snapshot
        .files
        .iter()
        .find(|f| f.path == file)
        .ok_or_else(|| AppError::new("invalid_path", "Choose a changed file."))?;
    let path = target(root, file)?;
    if action == "discard_file" {
        if change.conflicted() || change.original_path.is_some() {
            return Err(AppError::new(
                "invalid_request",
                "Resolve conflicts or renamed files explicitly.",
            ));
        }
        let literal = format!(":(literal){file}");
        if change.index == "?" {
            fs::remove_file(path).map_err(io_error)?;
        } else if change.index == "A" {
            git.run(root, &["rm", "--cached", "-f", "--", &literal])?;
            if path.exists() {
                fs::remove_file(path).map_err(io_error)?;
            }
        } else {
            git.run(
                root,
                &[
                    "restore",
                    "--source=HEAD",
                    "--staged",
                    "--worktree",
                    "--",
                    &literal,
                ],
            )?;
        }
        return Ok(String::new());
    }
    // Root-anchored, escaped patterns cannot unintentionally ignore unrelated files.
    let escape = |text: &str| {
        text.chars().fold(String::new(), |mut out, ch| {
            if matches!(ch, '\\' | '*' | '?' | '[' | ']' | '!' | '#' | ' ') {
                out.push('\\');
            }
            out.push(ch);
            out
        })
    };
    let pattern = match action {
        "ignore_file" => format!("/{}", escape(file)),
        "ignore_folder" => {
            let parent = Path::new(file)
                .parent()
                .filter(|p| !p.as_os_str().is_empty())
                .ok_or_else(|| {
                    AppError::new("invalid_request", "This file is in the repository root.")
                })?;
            format!("/{}/", escape(&parent.to_string_lossy().replace('\\', "/")))
        }
        "ignore_extension" => {
            let ext = Path::new(file)
                .extension()
                .and_then(|v| v.to_str())
                .ok_or_else(|| AppError::new("invalid_request", "This file has no extension."))?;
            format!("*.{}", escape(ext))
        }
        _ => return Err(AppError::new("invalid_request", "Unsupported file action.")),
    };
    let ignore = target(root, ".gitignore")?;
    let mut content = match fs::read_to_string(&ignore) {
        Ok(content) => content,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(io_error(e)),
    };
    if !content.lines().any(|line| line == pattern) {
        if !content.is_empty() && !content.ends_with('\n') {
            content.push('\n');
        }
        content.push_str(&pattern);
        content.push('\n');
        fs::write(ignore, content).map_err(io_error)?;
    }
    Ok(String::new())
}
