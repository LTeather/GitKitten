//! Repository paths as strings. Git paths are bytes, and on Linux they need not
//! be UTF-8, but the frontend and JSON need text. Each byte that is not part of
//! valid UTF-8 becomes one private-use character (U+10FE80 to U+10FEFF), and
//! becomes that byte again when the path goes to Git or the filesystem. Keep in
//! step with `displayPath` in src/paths.ts, which shows such bytes as `\xE9`.
use std::{
    ffi::OsString,
    path::{Path, PathBuf},
};

const BASE: u32 = 0x10FE00;

fn escaped(c: char) -> Option<u8> {
    (c as u32)
        .checked_sub(BASE)
        .filter(|byte| (0x80..=0xFF).contains(byte))
        .map(|byte| byte as u8)
}

fn escape(byte: u8) -> char {
    char::from_u32(BASE + u32::from(byte)).expect("private-use character")
}

/// Text for raw path bytes; `bytes` restores them exactly. A real character in
/// the reserved range has its own bytes escaped, so no two paths share a text.
pub fn from_bytes(raw: &[u8]) -> String {
    let mut text = String::with_capacity(raw.len());
    for chunk in raw.utf8_chunks() {
        for c in chunk.valid().chars() {
            if escaped(c).is_some() {
                let mut buffer = [0; 4];
                text.extend(c.encode_utf8(&mut buffer).bytes().map(escape));
            } else {
                text.push(c);
            }
        }
        text.extend(chunk.invalid().iter().copied().map(escape));
    }
    text
}

pub fn bytes(text: &str) -> Vec<u8> {
    let mut raw = Vec::with_capacity(text.len());
    for c in text.chars() {
        match escaped(c) {
            Some(byte) => raw.push(byte),
            None => raw.extend(c.encode_utf8(&mut [0; 4]).bytes()),
        }
    }
    raw
}

/// The path or Git argument for the operating system. `None` on Windows when it
/// holds bytes that are not UTF-8: names there are Unicode, so no such file can
/// be passed to Git or exist on disk.
pub fn os(text: &str) -> Option<OsString> {
    if !text.chars().any(|c| escaped(c).is_some()) {
        return Some(text.into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStringExt;
        Some(OsString::from_vec(bytes(text)))
    }
    #[cfg(not(unix))]
    None
}

/// `file` inside `root`. Without an equivalent on this system the escaped name
/// is used, which names no existing file.
pub fn join(root: &Path, file: &str) -> PathBuf {
    root.join(os(file).unwrap_or_else(|| file.into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn any_bytes_round_trip_and_stay_distinct() {
        let reserved = "\u{10FEE9}.txt";
        for raw in [
            &b"plain/cat.txt"[..],
            "caf\u{e9} \u{1F431}.txt".as_bytes(),
            b"caf\xE9.txt",
            b"\xFF\xFE/\xC3(\xE2\x82",
            reserved.as_bytes(),
        ] {
            assert_eq!(bytes(&from_bytes(raw)), raw);
        }
        assert_eq!(from_bytes(b"cat"), "cat");
        assert_eq!(from_bytes(b"caf\xE9"), "caf\u{10FEE9}");
        assert_ne!(from_bytes(reserved.as_bytes()), from_bytes(b"\xE9.txt"));
        assert_eq!(os("cat"), Some("cat".into()));
        assert_eq!(os("caf\u{10FEE9}").is_some(), cfg!(unix));
    }
}
