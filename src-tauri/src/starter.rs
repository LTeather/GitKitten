//! The files a new repository can start with.
use crate::git::{io_error, Result};
use serde::Deserialize;
use std::{
    fs::OpenOptions,
    io::{ErrorKind, Write},
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

#[derive(Default, Deserialize)]
pub struct StarterFiles {
    pub readme: bool,
    /// The name of one of GitHub's templates, such as `Node`.
    pub gitignore: Option<String>,
    /// The key of one of GitHub's licences, such as `mit`.
    pub license: Option<String>,
}

/// Write each file, keeping any that the folder already has.
pub fn write(root: &Path, files: &[(&str, String)]) -> Result<()> {
    for (name, text) in files {
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(root.join(name))
        {
            Ok(mut file) => file.write_all(text.as_bytes()).map_err(io_error)?,
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            Err(error) => return Err(io_error(error)),
        }
    }
    Ok(())
}

/// Fill in the placeholders of licences that name their owner. Others only show
/// such text as an example, with different brackets.
pub fn license_for(text: &str, owner: &str) -> String {
    let text = text.replace("[year]", &year(SystemTime::now()).to_string());
    if owner.is_empty() {
        return text; // Better a visible gap than a licence from nobody.
    }
    text.replace("[fullname]", owner)
}

/// The year in UTC.
fn year(now: SystemTime) -> u64 {
    let days = now
        .duration_since(UNIX_EPOCH)
        .unwrap_or(Duration::ZERO)
        .as_secs()
        / 86_400;
    let leap = |year: u64| {
        year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400))
    };
    let (mut year, mut left) = (1970, days);
    while left >= 365 + u64::from(leap(year)) {
        left -= 365 + u64::from(leap(year));
        year += 1;
    }
    year
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn writes_starter_files_without_replacing_any() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("README.md"), "mine").unwrap();
        let files = [("README.md", "# new".into()), (".gitignore", "dist".into())];
        write(dir.path(), &files).unwrap();
        let read = |name: &str| std::fs::read_to_string(dir.path().join(name)).unwrap();
        assert_eq!(read("README.md"), "mine");
        assert_eq!(read(".gitignore"), "dist");
    }
    #[test]
    fn licences_name_their_owner_and_year() {
        let at = |seconds| year(UNIX_EPOCH + Duration::from_secs(seconds));
        assert_eq!(at(0), 1970);
        assert_eq!(at(1_735_689_599), 2024);
        assert_eq!(at(1_735_689_600), 2025);
        let text = license_for("(c) [year] [fullname], [yyyy]", "Ada Kitten");
        assert!(text.ends_with(" Ada Kitten, [yyyy]") && !text.contains("[year]"));
    }
}
