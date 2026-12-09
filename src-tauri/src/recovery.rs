//! Commits the reflog still remembers but no branch, tag or remote reaches any more,
//! such as those left behind by a reset, a rebase or a deleted branch. Finding them
//! only reads the repository; they come back through the ordinary branch and
//! cherry-pick actions.
use crate::git::{GitService, Result};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

/// Reflog entries read, newest first; older ones are rarely what someone is after.
const ENTRY_LIMIT: &str = "--max-count=5000";
/// Lost commits listed at most.
const LIST_LIMIT: usize = 200;

#[derive(Debug, Serialize)]
pub struct LostCommit {
    pub oid: String,
    pub subject: String,
    pub author: String,
    /// When it was committed (ISO 8601).
    pub date: String,
    /// The last time HEAD or a branch pointed at it (ISO 8601).
    pub seen: String,
    /// HEAD, or the branch whose log remembers it.
    pub reference: String,
    /// What moved away from it, as Git logged it, such as `reset: moving to HEAD~1`.
    pub left: Option<String>,
}

struct Entry {
    oid: String,
    reference: String,
    when: String,
    subject: String,
}

impl GitService {
    pub fn lost_commits(&self, path: &str) -> Result<Vec<LostCommit>> {
        let root = self.root(path)?;
        // A repository without commits has no reflog to read.
        if self
            .text(&root, &["rev-parse", "--quiet", "--verify", "HEAD"])
            .is_err()
        {
            return Ok(vec![]);
        }
        let log = self.text(
            &root,
            &[
                "log",
                "--walk-reflogs",
                "--all",
                ENTRY_LIMIT,
                "--date=iso-strict",
                "--format=%H%x00%gD%x00%gs",
            ],
        )?;
        let entries = parse_reflog(&log);
        // Every entry's commit, newest sighting first, then whichever no ref reaches.
        let mut latest: HashMap<&str, (&Entry, Option<&str>)> = HashMap::new();
        for (index, entry) in entries.iter().enumerate() {
            // The entry just before, in the same log, is what moved away from it.
            let left = entries[..index]
                .iter()
                .rev()
                .find(|newer| newer.reference == entry.reference)
                .map(|newer| newer.subject.as_str());
            match latest.get(entry.oid.as_str()) {
                Some((seen, _)) if seen.when >= entry.when => {}
                _ => {
                    latest.insert(&entry.oid, (entry, left));
                }
            }
        }
        if latest.is_empty() {
            return Ok(vec![]);
        }
        let mut input = String::new();
        for oid in latest.keys() {
            input.push_str(oid);
            input.push('\n');
        }
        input.push_str("--not\n--all\n");
        // Commits already removed by garbage collection are left out.
        let unreachable = self.run_with_input(
            &root,
            &["rev-list", "--stdin", "--ignore-missing"],
            input.as_bytes(),
        )?;
        let unreachable: HashSet<String> = String::from_utf8_lossy(&unreachable)
            .lines()
            .filter(|oid| latest.contains_key(oid))
            .map(str::to_owned)
            .collect();
        let mut lost: Vec<_> = latest
            .into_iter()
            .filter(|(oid, _)| unreachable.contains(*oid))
            .map(|(_, found)| found)
            .collect();
        lost.sort_by(|(a, _), (b, _)| b.when.cmp(&a.when).then(a.oid.cmp(&b.oid)));
        lost.truncate(LIST_LIMIT);
        if lost.is_empty() {
            return Ok(vec![]);
        }
        let oids: String = lost
            .iter()
            .map(|(entry, _)| format!("{}\n", entry.oid))
            .collect();
        let described = self.run_with_input(
            &root,
            &[
                "log",
                "--stdin",
                "--no-walk=unsorted",
                "--format=%H%x00%s%x00%an%x00%aI",
            ],
            oids.as_bytes(),
        )?;
        let described: HashMap<String, (String, String, String)> =
            String::from_utf8_lossy(&described)
                .lines()
                .filter_map(|line| {
                    let [oid, subject, author, date] = line.split('\0').collect::<Vec<_>>()[..]
                    else {
                        return None;
                    };
                    Some((oid.into(), (subject.into(), author.into(), date.into())))
                })
                .collect();
        Ok(lost
            .into_iter()
            .filter_map(|(entry, left)| {
                let (subject, author, date) = described.get(&entry.oid)?.clone();
                Some(LostCommit {
                    oid: entry.oid.clone(),
                    subject,
                    author,
                    date,
                    seen: entry.when.clone(),
                    reference: entry.reference.clone(),
                    left: left.map(str::to_owned),
                })
            })
            .collect())
    }
}

/// Entries of HEAD's and local branches' logs. The stash keeps its own log, and
/// remote branches move with other people's pushes, so neither is read.
fn parse_reflog(log: &str) -> Vec<Entry> {
    log.lines()
        .filter_map(|line| {
            let [oid, selector, subject] = line.split('\0').collect::<Vec<_>>()[..] else {
                return None;
            };
            let (reference, when) = selector.strip_suffix('}')?.rsplit_once("@{")?;
            let reference = if reference == "HEAD" {
                "HEAD"
            } else {
                reference.strip_prefix("refs/heads/")?
            };
            Some(Entry {
                oid: oid.into(),
                reference: reference.into(),
                when: when.into(),
                subject: subject.into(),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use crate::git::GitService;
    use std::{path::Path, process::Command};

    fn git(dir: &Path, args: &[&str]) -> String {
        let output = Command::new("git")
            .current_dir(dir)
            .args(args)
            .env("GIT_COMMITTER_NAME", "Test")
            .env("GIT_COMMITTER_EMAIL", "test@example.com")
            .env("GIT_AUTHOR_NAME", "Test")
            .env("GIT_AUTHOR_EMAIL", "test@example.com")
            .output()
            .unwrap();
        assert!(output.status.success(), "{args:?}: {output:?}");
        String::from_utf8_lossy(&output.stdout).trim().into()
    }
    fn commit(dir: &Path, name: &str) -> String {
        std::fs::write(dir.join(name), name).unwrap();
        git(dir, &["add", name]);
        git(dir, &["commit", "-q", "-m", name]);
        git(dir, &["rev-parse", "HEAD"])
    }

    #[test]
    fn finds_commits_left_by_resets_and_deleted_branches_but_not_stashes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path();
        git(path, &["init", "-q", "-b", "main"]);
        let service = GitService::new("git".into());
        let root = path.to_str().unwrap();
        assert!(service.lost_commits(root).unwrap().is_empty());
        commit(path, "one");
        let two = commit(path, "two");
        git(path, &["switch", "-q", "-c", "side"]);
        let side = commit(path, "side");
        git(path, &["switch", "-q", "main"]);
        git(path, &["branch", "-q", "-D", "side"]);
        git(path, &["reset", "-q", "--hard", "HEAD~1"]);
        std::fs::write(path.join("one"), "changed").unwrap();
        git(path, &["stash", "-q"]);
        // Still reachable from a tag, so not lost.
        let tagged = commit(path, "tagged");
        git(path, &["tag", "keep"]);
        git(path, &["reset", "-q", "--hard", "HEAD~1"]);

        let lost = service.lost_commits(root).unwrap();
        let oids: Vec<_> = lost.iter().map(|commit| commit.oid.as_str()).collect();
        assert!(oids.contains(&two.as_str()), "{lost:?}");
        assert!(oids.contains(&side.as_str()), "{lost:?}");
        assert!(!oids.contains(&tagged.as_str()), "{lost:?}");
        assert!(lost
            .iter()
            .all(|commit| !commit.subject.starts_with("WIP on")));
        let found = lost.iter().find(|commit| commit.oid == two).unwrap();
        assert_eq!(found.subject, "two");
        assert_eq!(found.author, "Test");
        assert!(found
            .left
            .as_deref()
            .unwrap()
            .starts_with("reset: moving to HEAD~1"));
        assert_eq!(lost.len(), 2, "{lost:?}");
    }
}
