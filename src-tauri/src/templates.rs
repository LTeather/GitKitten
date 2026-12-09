//! Text a repository suggests for new pull requests, issues and commits: GitHub's
//! pull request and issue templates as committed at HEAD, and the file Git's
//! `commit.template` names. Only reads; nothing here runs or changes anything.
use crate::git::{GitService, Result};
use crate::paths;
use serde::Serialize;
use std::path::{Path, PathBuf};

/// Templates larger than this are not offered.
const SIZE_LIMIT: u64 = 64 * 1024;
/// Templates of one kind offered at most.
const COUNT_LIMIT: usize = 20;

#[derive(Debug, Serialize, PartialEq, Default)]
pub struct Template {
    /// What the template is called: its front matter's `name`, or its file name.
    pub name: String,
    /// The front matter's `about`, for issue templates.
    pub about: Option<String>,
    /// A title to start from, for issue templates.
    pub title: Option<String>,
    pub body: String,
}

#[derive(Debug, Serialize, Default)]
pub struct Templates {
    pub pull: Vec<Template>,
    pub issue: Vec<Template>,
    /// The text of the file `commit.template` names, when it can be read.
    pub commit: Option<String>,
}

/// A blob at HEAD: its ID, size and path.
struct Entry {
    oid: String,
    size: u64,
    path: String,
}

/// Parse `git ls-tree -z -l` output; names that are not UTF-8 are left out.
fn parse_tree(raw: &[u8]) -> Vec<Entry> {
    raw.split(|byte| *byte == 0)
        .filter_map(|record| {
            let text = std::str::from_utf8(record).ok()?;
            let (info, path) = text.split_once('\t')?;
            let mut fields = info.split_whitespace();
            let (_mode, kind, oid, size) = (
                fields.next()?,
                fields.next()?,
                fields.next()?,
                fields.next()?,
            );
            if kind != "blob" {
                return None;
            }
            Some(Entry {
                oid: oid.to_owned(),
                size: size.parse().ok()?,
                path: path.to_owned(),
            })
        })
        .collect()
}

/// Where GitHub looks for a pull request template, case ignored: the root, `docs`
/// and `.github`, as one file or a folder of them.
fn is_pull_template(path: &str) -> bool {
    let path = path.to_ascii_lowercase();
    let file = |dir: &str| {
        path == format!("{dir}pull_request_template.md")
            || path == format!("{dir}pull_request_template")
            || (path.starts_with(&format!("{dir}pull_request_template/"))
                && path.ends_with(".md")
                && path.matches('/').count() == dir.matches('/').count() + 1)
    };
    file("") || file("docs/") || file(".github/")
}

/// Markdown issue templates; GitHub's YAML issue forms are not offered.
fn is_issue_template(path: &str) -> bool {
    let path = path.to_ascii_lowercase();
    path.starts_with(".github/issue_template/")
        && path.ends_with(".md")
        && path.matches('/').count() == 2
}

/// Split off a template's `---` front matter, reading its simple `key: value` lines.
fn front_matter(text: &str) -> (Vec<(String, String)>, &str) {
    let Some(rest) = text
        .strip_prefix("---\n")
        .or_else(|| text.strip_prefix("---\r\n"))
    else {
        return (vec![], text);
    };
    let Some(end) = rest.find("\n---") else {
        return (vec![], text);
    };
    let fields = rest[..end]
        .lines()
        .filter_map(|line| {
            let (key, value) = line.split_once(':')?;
            let value = value
                .trim()
                .trim_matches(|c: char| c == '"' || c == '\'')
                .trim();
            (!key.starts_with(' ')).then(|| (key.trim().to_owned(), value.to_owned()))
        })
        .collect();
    let body = &rest[end + 4..];
    let body = body.split_once('\n').map_or("", |(_, body)| body);
    (fields, body.trim_start_matches(['\r', '\n']))
}

fn file_name(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    let stem = name.strip_suffix(".md").unwrap_or(name);
    stem.replace(['_', '-'], " ")
}

fn template(path: &str, text: &str, issue: bool) -> Template {
    if !issue {
        return Template {
            name: file_name(path),
            body: text.to_owned(),
            ..Default::default()
        };
    }
    let (fields, body) = front_matter(text);
    let field = |name: &str| {
        fields
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.clone())
            .filter(|value| !value.is_empty())
    };
    Template {
        name: field("name").unwrap_or_else(|| file_name(path)),
        about: field("about"),
        title: field("title"),
        body: body.to_owned(),
    }
}

/// The text of a regular file of at most `SIZE_LIMIT` bytes, if it is UTF-8.
fn small_file(path: &Path) -> Option<String> {
    let metadata = std::fs::metadata(path).ok()?;
    if !metadata.is_file() || metadata.len() > SIZE_LIMIT {
        return None;
    }
    String::from_utf8(std::fs::read(path).ok()?).ok()
}

/// The file `commit.template` names, read as Git would from the working tree's root.
fn commit_template(git: &GitService, root: &Path) -> Option<String> {
    let raw = git
        .run(root, &["config", "--path", "--get", "commit.template"])
        .ok()?;
    let raw = raw.strip_suffix(b"\n").unwrap_or(&raw);
    if raw.is_empty() {
        return None;
    }
    let configured = PathBuf::from(paths::os(&paths::from_bytes(raw))?);
    let text = small_file(&root.join(configured))?;
    // Git leaves out comment lines, so they are not offered as message text either.
    let kept = text
        .lines()
        .filter(|line| !line.starts_with('#'))
        .collect::<Vec<_>>()
        .join("\n");
    let kept = kept.trim_end();
    (!kept.trim().is_empty()).then(|| kept.to_owned())
}

pub fn read(git: &GitService, path: &str) -> Result<Templates> {
    let root = git.root(path)?;
    let commit = commit_template(git, &root);
    if git
        .run(
            &root,
            &["rev-parse", "--verify", "--quiet", "HEAD^{commit}"],
        )
        .is_err()
    {
        return Ok(Templates {
            commit,
            ..Default::default()
        });
    }
    let mut entries = parse_tree(&git.run(&root, &["ls-tree", "-z", "-l", "HEAD"])?);
    entries.extend(parse_tree(&git.run(
        &root,
        &[
            "ls-tree", "-r", "-z", "-l", "HEAD", "--", "docs", ".github", "DOCS", ".GITHUB",
        ],
    )?));
    let mut templates = Templates {
        commit,
        ..Default::default()
    };
    for entry in entries.iter().filter(|entry| entry.size <= SIZE_LIMIT) {
        let issue = is_issue_template(&entry.path);
        let list = if issue {
            &mut templates.issue
        } else if is_pull_template(&entry.path) {
            &mut templates.pull
        } else {
            continue;
        };
        if list.len() >= COUNT_LIMIT {
            continue;
        }
        let Ok(text) = String::from_utf8(git.run(&root, &["cat-file", "blob", &entry.oid])?) else {
            continue;
        };
        list.push(template(&entry.path, &text, issue));
    }
    templates.pull.sort_by(|a, b| a.name.cmp(&b.name));
    templates.issue.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(templates)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::tests::test_service;

    #[test]
    fn finds_templates_where_github_looks() {
        for path in [
            "PULL_REQUEST_TEMPLATE.md",
            "docs/pull_request_template.md",
            ".github/pull_request_template.md",
            ".github/PULL_REQUEST_TEMPLATE/bug.md",
        ] {
            assert!(is_pull_template(path), "{path}");
        }
        for path in [
            "src/pull_request_template.md",
            ".github/PULL_REQUEST_TEMPLATE/old/bug.md",
            "README.md",
        ] {
            assert!(!is_pull_template(path), "{path}");
        }
        assert!(is_issue_template(".github/ISSUE_TEMPLATE/bug_report.md"));
        assert!(!is_issue_template(".github/ISSUE_TEMPLATE/config.yml"));
        assert!(!is_issue_template(".github/ISSUE_TEMPLATE/forms/bug.md"));
    }

    #[test]
    fn issue_templates_take_their_name_and_title_from_front_matter() {
        let text = "---\nname: Bug report\nabout: Something broke\ntitle: \"[Bug] \"\nlabels: bug\n---\n\n## Steps\n";
        let found = template(".github/ISSUE_TEMPLATE/bug.md", text, true);
        assert_eq!(found.name, "Bug report");
        assert_eq!(found.about.as_deref(), Some("Something broke"));
        assert_eq!(found.title.as_deref(), Some("[Bug]"));
        assert_eq!(found.body, "## Steps\n");
        let plain = template(".github/ISSUE_TEMPLATE/feature_idea.md", "Idea", true);
        assert_eq!(plain.name, "feature idea");
        assert_eq!(plain.body, "Idea");
    }

    #[test]
    fn reads_committed_templates_and_the_commit_template() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let git = test_service();
        for args in [
            &["init", "-b", "main"][..],
            &["config", "user.name", "Test User"],
            &["config", "user.email", "test@example.com"],
            &["config", "core.autocrlf", "false"],
        ] {
            git.run(root, args).unwrap();
        }
        std::fs::create_dir_all(root.join(".github/ISSUE_TEMPLATE")).unwrap();
        std::fs::write(root.join(".github/pull_request_template.md"), "## Why\n").unwrap();
        std::fs::write(
            root.join(".github/ISSUE_TEMPLATE/bug.md"),
            "---\nname: Bug\n---\nWhat happened?\n",
        )
        .unwrap();
        std::fs::write(root.join("message.txt"), "# a comment\nfeat: \n\nWhy:\n").unwrap();
        git.run(root, &["add", "."]).unwrap();
        git.run(root, &["commit", "-m", "templates"]).unwrap();
        // Uncommitted templates are not GitHub's yet.
        std::fs::write(root.join("PULL_REQUEST_TEMPLATE.md"), "draft").unwrap();
        git.run(root, &["config", "commit.template", "message.txt"])
            .unwrap();

        let found = read(&git, &root.to_string_lossy()).unwrap();
        assert_eq!(found.pull.len(), 1);
        assert_eq!(found.pull[0].body, "## Why\n");
        assert_eq!(found.issue.len(), 1);
        assert_eq!(found.issue[0].name, "Bug");
        assert_eq!(found.commit.as_deref(), Some("feat: \n\nWhy:"));
    }
}
