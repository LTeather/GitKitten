use crate::git::{io_error, validate_oid, AppError, Diff, GitService, Result};
use crate::paths;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use std::path::Path;

const MAX_IMAGE_BYTES: u64 = 10_000_000;

#[derive(Serialize)]
pub struct ImageComparison {
    pub before: Option<String>,
    pub after: Option<String>,
}

pub fn mime_type(file: &str) -> Option<&'static str> {
    match Path::new(file)
        .extension()?
        .to_str()?
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "bmp" => Some("image/bmp"),
        "ico" => Some("image/x-icon"),
        "avif" => Some("image/avif"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

fn check_size(size: u64) -> Result<()> {
    if size > MAX_IMAGE_BYTES {
        return Err(AppError::new(
            "image_too_large",
            "Image exceeds the 10 MB preview limit. Open it in an image editor.",
        ));
    }
    Ok(())
}

fn working(root: &Path, file: &str) -> Result<Option<Vec<u8>>> {
    let path = paths::join(root, file);
    if !path.exists() {
        return Ok(None);
    }
    let resolved = std::fs::canonicalize(path).map_err(io_error)?;
    if !resolved.starts_with(root) {
        return Err(AppError::new(
            "invalid_path",
            "Image is outside the repository.",
        ));
    }
    check_size(std::fs::metadata(&resolved).map_err(io_error)?.len())?;
    Ok(Some(std::fs::read(resolved).map_err(io_error)?))
}

fn blob(git: &GitService, root: &Path, object: &str) -> Result<Option<Vec<u8>>> {
    let size = match git.text(root, &["cat-file", "-s", object]) {
        Ok(size) => size,
        Err(_) => return Ok(None),
    };
    check_size(size.parse().map_err(io_error)?)?;
    git.run(root, &["show", object]).map(Some)
}

pub fn load(
    git: &GitService,
    root: &Path,
    file: &str,
    source: &str,
    oid: Option<&str>,
    mime: &str,
) -> Result<Diff> {
    let (before, after) = match source {
        "untracked" => (None, working(root, file)?),
        "working" => (
            blob(git, root, &format!("HEAD:{file}"))?,
            working(root, file)?,
        ),
        "unstaged" => (blob(git, root, &format!(":{file}"))?, working(root, file)?),
        "staged" => (
            blob(git, root, &format!("HEAD:{file}"))?,
            blob(git, root, &format!(":{file}"))?,
        ),
        "commit" => {
            let oid = oid.ok_or_else(|| AppError::new("invalid_request", "Commit is required."))?;
            validate_oid(oid)?;
            git.run(
                root,
                &["rev-parse", "--verify", &format!("{oid}^{{commit}}")],
            )?;
            (
                blob(git, root, &format!("{oid}^:{file}"))?,
                blob(git, root, &format!("{oid}:{file}"))?,
            )
        }
        _ => return Err(AppError::new("invalid_request", "Unknown image source.")),
    };
    let data_url = |bytes: Vec<u8>| format!("data:{mime};base64,{}", STANDARD.encode(bytes));
    Ok(Diff {
        text: String::new(),
        binary: true,
        truncated: false,
        image: Some(ImageComparison {
            before: before.map(data_url),
            after: after.map(data_url),
        }),
    })
}
