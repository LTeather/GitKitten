use crate::git::{
    io_error, validate_file_path, validate_oid, AppError, GitService, Result, Snapshot,
};
use crate::paths;
use std::{
    ffi::OsString,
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

/// Editors "Open in editor" knows: VS Code, Cursor, Windsurf and Zed open through
/// their URL schemes, JetBrains IDEs are found where they are usually installed, and
/// `custom` starts a chosen program directly (never through a shell).
pub const EDITORS: [&str; 7] = [
    "vscode", "cursor", "windsurf", "zed", "webstorm", "phpstorm", "custom",
];

/// Where a JetBrains IDE's launcher usually is: on PATH, among JetBrains Toolbox's
/// scripts, or in the IDE's own installation. `name` is `webstorm` or `phpstorm`.
fn jetbrains_candidates(name: &str) -> Vec<PathBuf> {
    let title = if name == "webstorm" {
        "WebStorm"
    } else {
        "PhpStorm"
    };
    let mut found = vec![];
    let programs: &[String] = if cfg!(windows) {
        &[
            format!("{name}64.exe"),
            format!("{name}.exe"),
            format!("{name}.cmd"),
        ]
    } else {
        &[name.to_string()]
    };
    if let Some(path) = std::env::var_os("PATH") {
        for folder in std::env::split_paths(&path) {
            found.extend(programs.iter().map(|program| folder.join(program)));
        }
    }
    let home =
        std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    if cfg!(windows) {
        if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
            let scripts = local.join("JetBrains").join("Toolbox").join("scripts");
            found.extend(programs.iter().map(|program| scripts.join(program)));
            found.extend(installed_in(&local.join("Programs"), title, name));
        }
        for variable in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(folder) = std::env::var_os(variable).map(PathBuf::from) {
                found.extend(installed_in(&folder.join("JetBrains"), title, name));
            }
        }
    } else if cfg!(target_os = "macos") {
        let bundle = |folder: PathBuf| {
            folder
                .join(format!("{title}.app"))
                .join("Contents/MacOS")
                .join(name)
        };
        found.push(bundle(PathBuf::from("/Applications")));
        if let Some(home) = &home {
            found.push(bundle(home.join("Applications")));
            found.push(
                home.join("Library/Application Support/JetBrains/Toolbox/scripts")
                    .join(name),
            );
        }
    } else {
        if let Some(home) = &home {
            found.push(
                home.join(".local/share/JetBrains/Toolbox/scripts")
                    .join(name),
            );
        }
        found.push(PathBuf::from("/snap/bin").join(name));
        found.extend(installed_in(Path::new("/opt"), title, name));
    }
    found
}

/// Launchers in folders such as `WebStorm 2025.3/bin`, newest version first.
fn installed_in(folder: &Path, title: &str, name: &str) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return vec![];
    };
    let mut folders: Vec<PathBuf> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            path.file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|folder| folder.to_lowercase().starts_with(&title.to_lowercase()))
        })
        .collect();
    folders.sort();
    folders.reverse();
    let program = if cfg!(windows) {
        format!("{name}64.exe")
    } else {
        format!("{name}.sh")
    };
    folders
        .into_iter()
        .map(|folder| folder.join("bin").join(&program))
        .collect()
}

fn jetbrains_program(name: &str) -> Result<PathBuf> {
    jetbrains_candidates(name)
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| {
            let title = if name == "webstorm" { "WebStorm" } else { "PhpStorm" };
            AppError::new(
                "editor_missing",
                format!(
                    "{title} was not found. Install it, or choose its program with Other editor in Settings."
                ),
            )
        })
}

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

/// A canonical path as other programs expect it: many do not understand the
/// `\\?\` prefix Windows puts before it.
fn plain(path: &Path) -> PathBuf {
    #[cfg(windows)]
    if let Some(text) = path.to_str() {
        if let Some(share) = text.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{share}"));
        }
        if let Some(rest) = text.strip_prefix(r"\\?\") {
            return PathBuf::from(rest);
        }
    }
    path.to_path_buf()
}

/// Arguments that open `file` in a chosen program, at `line` when the program is
/// one whose way of asking for a line is known.
fn editor_arguments(program: &Path, file: &Path, line: Option<u32>) -> Vec<OsString> {
    let file = file.as_os_str().to_owned();
    let Some(line) = line else {
        return vec![file];
    };
    let name = program
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    let mut at_line = file.clone();
    at_line.push(format!(":{line}"));
    match name.as_str() {
        "code" | "code-insiders" | "codium" | "vscodium" | "cursor" | "windsurf" => {
            vec!["--goto".into(), at_line]
        }
        "subl" | "sublime_text" | "zed" => vec![at_line],
        "notepad++" => vec![format!("-n{line}").into(), file],
        "vim" | "gvim" | "nvim" | "nvim-qt" | "emacs" | "emacsclient" | "gedit" => {
            vec![format!("+{line}").into(), file]
        }
        "kate" | "idea" | "idea64" | "webstorm" | "webstorm64" | "pycharm" | "pycharm64"
        | "rider" | "rider64" | "clion" | "clion64" | "goland" | "goland64" | "phpstorm"
        | "phpstorm64" | "rustrover" | "rustrover64" | "rubymine" | "rubymine64" => {
            vec!["--line".into(), line.to_string().into(), file]
        }
        _ => vec![file],
    }
}

/// The address that opens `file` in an editor with its own URL scheme.
fn editor_url(scheme: &str, file: &Path, line: Option<u32>) -> Result<String> {
    let file_url = url::Url::from_file_path(file)
        .map_err(|_| AppError::new("invalid_path", "Invalid file path"))?;
    let line = line.map(|line| format!(":{line}")).unwrap_or_default();
    Ok(format!("{scheme}://file{}{line}", file_url.path()))
}

fn open_in_editor(file: &Path, editor: &Editor, line: Option<u32>) -> Result<()> {
    let scheme = match editor.kind.as_str() {
        "vscode" => "vscode",
        "cursor" => "cursor",
        "windsurf" => "windsurf",
        "zed" => "zed",
        "webstorm" | "phpstorm" => {
            let program = jetbrains_program(&editor.kind)?;
            std::process::Command::new(&program)
                .args(editor_arguments(&program, &plain(file), line))
                .spawn()
                .map_err(io_error)?;
            return Ok(());
        }
        "custom" => {
            let program = Path::new(editor.path.trim());
            if !program.is_absolute() || !program.is_file() {
                return Err(AppError::new(
                    "editor_missing",
                    "Choose your editor's program in Settings.",
                ));
            }
            std::process::Command::new(program)
                .args(editor_arguments(program, &plain(file), line))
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
    open::that(editor_url(scheme, file, line)?).map_err(io_error)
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
        "reveal" => open::that(plain(&root)).map_err(io_error),
        "editor" => open_in_editor(&root, editor, None),
        _ => Err(AppError::new(
            "invalid_request",
            "Unsupported folder action.",
        )),
    }
}

/// Open or show a validated working file. `line` is where an editor should start.
pub fn open_file(
    git: &GitService,
    path: &str,
    file: &str,
    action: &str,
    editor: &Editor,
    line: Option<u32>,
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
        "editor" => open_in_editor(&file, editor, line.filter(|line| *line > 0)),
        "reveal" => {
            #[cfg(target_os = "windows")]
            {
                std::process::Command::new("explorer.exe")
                    .arg(format!("/select,{}", plain(&file).display()))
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

/// Put a file back as it was in commit `oid`. Only the working file changes, and the
/// version it replaces goes to the Trash first. The caller holds the repository lock.
pub fn restore(git: &GitService, root: &Path, file: &str, oid: &str) -> Result<String> {
    validate_oid(oid)?;
    validate_file_path(file)?;
    // Its folder may be gone too, so check the folders that are still there.
    let mut folder = Path::new(file).parent();
    while let Some(parent) = folder.filter(|parent| !parent.as_os_str().is_empty()) {
        let path = paths::join(root, &parent.to_string_lossy());
        if fs::symlink_metadata(&path).is_ok_and(|found| !found.is_dir()) {
            return Err(AppError::new(
                "invalid_path",
                "Something else is now where this file's folder was.",
            ));
        }
        folder = parent.parent();
    }
    let entry = git.text(root, &["ls-tree", "--full-tree", oid, "--", file])?;
    if !entry.starts_with("100") {
        return Err(AppError::new(
            "invalid_path",
            "That commit has no regular file with this name.",
        ));
    }
    let literal = format!(":(literal){file}");
    let path = paths::join(root, file);
    let existing = fs::symlink_metadata(&path).ok();
    if existing.as_ref().is_some_and(|found| !found.is_file()) {
        return Err(AppError::new(
            "invalid_path",
            "Something else is now where this file was.",
        ));
    }
    if existing.is_some() {
        if git
            .run(root, &["diff", "--quiet", oid, "--", &literal])
            .is_ok()
        {
            return Err(AppError::new(
                "invalid_request",
                "This file is already the same as that version.",
            ));
        }
        git.discard_to_trash(&path)?;
    }
    let source = format!("--source={oid}");
    git.run(root, &["restore", &source, "--worktree", "--", &literal])
        .map_err(|error| {
            if existing.is_none() {
                return error;
            }
            AppError::new(
                &error.code,
                format!(
                    "{} The version you had is in the {}.",
                    error.message,
                    if cfg!(windows) {
                        "Recycle Bin"
                    } else {
                        "Trash"
                    }
                ),
            )
        })?;
    Ok(String::new())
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_each_editor_for_a_line_in_its_own_way() {
        let arguments = |program: &str, line| {
            editor_arguments(Path::new(program), Path::new("/cat/a b.txt"), line)
                .into_iter()
                .map(|argument| argument.into_string().unwrap())
                .collect::<Vec<_>>()
        };
        assert_eq!(arguments("/bin/subl", None), ["/cat/a b.txt"]);
        assert_eq!(arguments("/bin/subl", Some(7)), ["/cat/a b.txt:7"]);
        assert_eq!(
            arguments("/bin/Code.exe", Some(7)),
            ["--goto", "/cat/a b.txt:7"]
        );
        assert_eq!(
            arguments("/bin/notepad++.exe", Some(7)),
            ["-n7", "/cat/a b.txt"]
        );
        assert_eq!(arguments("/bin/gvim", Some(7)), ["+7", "/cat/a b.txt"]);
        assert_eq!(
            arguments("/bin/idea64.exe", Some(7)),
            ["--line", "7", "/cat/a b.txt"]
        );
        // An unknown program gets only the file, never an argument it may misread.
        assert_eq!(arguments("/bin/notepad.exe", Some(7)), ["/cat/a b.txt"]);
    }

    #[test]
    fn jetbrains_installations_are_tried_newest_first() {
        let folder = tempfile::tempdir().unwrap();
        for version in ["WebStorm 2024.3", "WebStorm 2025.2", "PhpStorm 2025.2"] {
            fs::create_dir_all(folder.path().join(version).join("bin")).unwrap();
        }
        let found = installed_in(folder.path(), "WebStorm", "webstorm");
        assert_eq!(found.len(), 2);
        assert!(found[0].starts_with(folder.path().join("WebStorm 2025.2")));
        assert!(found[0].ends_with(if cfg!(windows) {
            "bin/webstorm64.exe"
        } else {
            "bin/webstorm.sh"
        }));
        assert_eq!(
            editor_arguments(&found[0], Path::new("/cat/a.txt"), Some(4)),
            ["--line", "4", "/cat/a.txt"]
        );
    }

    #[test]
    fn editor_addresses_carry_the_line() {
        let folder = tempfile::tempdir().unwrap();
        let file = fs::canonicalize(folder.path()).unwrap().join("a b.txt");
        assert!(editor_url("zed", &file, Some(3))
            .unwrap()
            .starts_with("zed://file/"));
        let address = editor_url("cursor", &file, Some(12)).unwrap();
        assert!(address.starts_with("cursor://file/"), "{address}");
        assert!(address.ends_with("/a%20b.txt:12"), "{address}");
        assert!(!address.contains('?'), "{address}");
        assert!(editor_url("vscode", &file, None)
            .unwrap()
            .ends_with("/a%20b.txt"));
    }

    #[cfg(windows)]
    #[test]
    fn other_programs_get_ordinary_windows_paths() {
        for (path, expected) in [
            (r"\\?\C:\cat\a.txt", r"C:\cat\a.txt"),
            (r"\\?\UNC\server\share\a.txt", r"\\server\share\a.txt"),
            (r"C:\cat", r"C:\cat"),
        ] {
            assert_eq!(plain(Path::new(path)), Path::new(expected));
        }
    }
}
