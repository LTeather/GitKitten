use crate::git::{io_error, validate_file_path, AppError, GitService, Result, Snapshot};
use crate::paths;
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
    let path = paths::join(root, file);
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

/// Editors "Open in editor" knows: three open through their URL schemes, and
/// `custom` starts a chosen program directly (never through a shell).
pub const EDITORS: [&str; 4] = ["vscode", "vscode-insiders", "cursor", "custom"];

/// Start an interactive terminal in a validated repository. No command text is
/// accepted from the frontend; the user types commands in the terminal itself.
pub fn open_terminal(git: &GitService, path: &str) -> Result<()> {
    let root = git.root(path)?;
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("powershell.exe")
            .args(["-NoLogo", "-NoProfile", "-NoExit"])
            .current_dir(&root)
            .creation_flags(0x00000010) // CREATE_NEW_CONSOLE: this is an interactive user action.
            .spawn()
            .map_err(io_error)?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-a", "Terminal"])
            .arg(&root)
            .spawn()
            .map_err(io_error)?;
    }
    #[cfg(target_os = "linux")]
    {
        for (program, flag) in [
            ("gnome-terminal", Some("--working-directory")),
            ("konsole", Some("--workdir")),
            ("x-terminal-emulator", None),
            ("xterm", None),
        ] {
            let mut command = std::process::Command::new(program);
            command.current_dir(&root);
            if let Some(flag) = flag {
                command.arg(flag).arg(&root);
            }
            if command.spawn().is_ok() {
                return Ok(());
            }
        }
        return Err(AppError::new(
            "terminal_missing",
            "Install a terminal such as GNOME Terminal, Konsole or xterm.",
        ));
    }
    #[cfg(not(target_os = "linux"))]
    Ok(())
}

pub struct Editor {
    pub kind: String,
    pub path: String,
}

fn open_in_editor(file: &Path, editor: &Editor) -> Result<()> {
    let scheme = match editor.kind.as_str() {
        "vscode" => "vscode",
        "vscode-insiders" => "vscode-insiders",
        "cursor" => "cursor",
        "custom" => {
            let program = Path::new(editor.path.trim());
            if !program.is_absolute() || !program.is_file() {
                return Err(AppError::new(
                    "editor_missing",
                    "Choose your editor's program in Settings.",
                ));
            }
            std::process::Command::new(program)
                .arg(file)
                .spawn()
                .map_err(io_error)?;
            return Ok(());
        }
        _ => {
            return Err(AppError::new(
                "invalid_request",
                "Choose an editor in Settings.",
            ))
        }
    };
    let file_url = url::Url::from_file_path(file)
        .map_err(|_| AppError::new("invalid_path", "Invalid file path"))?;
    open::that(format!("{scheme}://file{}", file_url.path())).map_err(io_error)
}

/// Open a validated repository's own folder.
pub fn open_folder(git: &GitService, path: &str, action: &str, editor: &Editor) -> Result<()> {
    let root = git.root(path)?;
    match action {
        // Opening a folder named like an app bundle would start it on macOS.
        "reveal" if cfg!(target_os = "macos") => std::process::Command::new("open")
            .arg("-R")
            .arg(&root)
            .spawn()
            .map(|_| ())
            .map_err(io_error),
        "reveal" => open::that(&root).map_err(io_error),
        "editor" => open_in_editor(&root, editor),
        _ => Err(AppError::new(
            "invalid_request",
            "Unsupported folder action.",
        )),
    }
}

pub fn open_file(
    git: &GitService,
    path: &str,
    file: &str,
    action: &str,
    editor: &Editor,
) -> Result<()> {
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
        "editor" => open_in_editor(&file, editor),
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
        // The working copy goes to the Trash first, so a discard can be recovered;
        // if that fails, nothing has changed.
        if change.index == "?" {
            git.discard_to_trash(&path)?;
        } else if change.index == "A" {
            git.run(root, &["rm", "--cached", "-f", "--", &literal])?;
            if path.is_file() {
                git.discard_to_trash(&path)?;
            }
        } else {
            if path.is_file() {
                git.discard_to_trash(&path)?;
            }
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
    let mut content = match fs::read(&ignore) {
        Ok(content) => paths::from_bytes(&content),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(io_error(e)),
    };
    if !content.lines().any(|line| line == pattern) {
        if !content.is_empty() && !content.ends_with('\n') {
            content.push('\n');
        }
        content.push_str(&pattern);
        content.push('\n');
        fs::write(ignore, paths::bytes(&content)).map_err(io_error)?;
    }
    Ok(String::new())
}
