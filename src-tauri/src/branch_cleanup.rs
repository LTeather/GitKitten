//! Finding and deleting local branches that are no longer needed: already merged
//! into the default branch, or whose branch on the remote was deleted.
use crate::git::{AppError, GitService, Result, Snapshot};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, path::Path};

/// A local branch and the commit it pointed to when it was listed.
#[derive(Clone, Debug, Deserialize)]
pub struct BranchTip {
    pub name: String,
    pub oid: String,
}

#[derive(Debug, Serialize)]
pub struct StaleBranch {
    pub name: String,
    pub oid: String,
    /// When its latest commit was made (ISO 8601).
    pub date: String,
    /// The default branch, locally or on a remote, has all of its commits.
    pub merged: bool,
    /// It tracked a remote branch that no longer exists.
    pub gone: bool,
    /// Commits that neither the default branch nor any remote branch has.
    pub unmerged: u32,
}
#[derive(Debug, Serialize)]
pub struct StaleBranches {
    /// The default branch they were compared with, when there is one.
    pub base: Option<String>,
    pub branches: Vec<StaleBranch>,
}

impl GitService {
    pub fn stale_branches(&self, path: &str) -> Result<StaleBranches> {
        let root = self.root(path)?;
        self.find_stale(&root, &self.snapshot(path)?)
    }

    fn find_stale(&self, root: &Path, snapshot: &Snapshot) -> Result<StaleBranches> {
        let exists = |name: &String| snapshot.references.iter().any(|r| r.name == *name);
        let base = snapshot.default_branch.clone().or_else(|| {
            ["main", "master"]
                .into_iter()
                .find(|name| exists(&format!("refs/heads/{name}")))
                .map(str::to_owned)
        });
        let mut bases = vec![];
        if let Some(base) = &base {
            bases.push(format!("refs/heads/{base}"));
            for remote in &snapshot.remotes {
                bases.push(format!("refs/remotes/{remote}/{base}"));
            }
            bases.retain(exists);
        }
        let mut merged = HashSet::new();
        for base in &bases {
            let option = format!("--merged={base}");
            let names = self.text(
                root,
                &["for-each-ref", &option, "--format=%(refname)", "refs/heads"],
            )?;
            merged.extend(names.lines().map(str::to_owned));
        }
        let listed = self.text(
            root,
            &[
                "for-each-ref",
                "--format=%(refname)%00%(objectname)%00%(committerdate:iso-strict)%00%(upstream:track)%00%(worktreepath)",
                "refs/heads",
            ],
        )?;
        let mut branches = vec![];
        for line in listed.lines() {
            let fields: Vec<_> = line.split('\0').collect();
            let [reference, oid, date, track, worktree] = fields[..] else {
                continue;
            };
            let Some(name) = reference.strip_prefix("refs/heads/") else {
                continue;
            };
            let (is_merged, gone) = (merged.contains(reference), track == "[gone]");
            // Checked-out branches, here or in another worktree, are in use.
            if !(is_merged || gone) || !worktree.is_empty() || base.as_deref() == Some(name) {
                continue;
            }
            let unmerged = if is_merged {
                0
            } else {
                let mut count = vec!["rev-list", "--count", reference, "--not", "--remotes"];
                count.extend(bases.iter().map(String::as_str));
                self.text(root, &count)?.parse().unwrap_or(u32::MAX)
            };
            branches.push(StaleBranch {
                name: name.into(),
                oid: oid.into(),
                date: date.into(),
                merged: is_merged,
                gone,
                unmerged,
            });
        }
        Ok(StaleBranches { base, branches })
    }

    /// Delete branches from a fresh list of stale ones, each still at the commit
    /// the user saw. The caller holds the repository lock.
    pub(crate) fn delete_branches(
        &self,
        root: &Path,
        snapshot: &Snapshot,
        chosen: &[BranchTip],
    ) -> Result<String> {
        if chosen.is_empty() {
            return Err(AppError::new(
                "invalid_request",
                "Choose at least one branch to delete.",
            ));
        }
        let stale = self.find_stale(root, snapshot)?.branches;
        if let Some(changed) = chosen.iter().find(|branch| {
            !stale
                .iter()
                .any(|item| item.name == branch.name && item.oid == branch.oid)
        }) {
            return Err(AppError::new(
                "stale_request",
                format!(
                    "{} changed since the list was made. Nothing was deleted; check the list again.",
                    changed.name
                ),
            ));
        }
        for group in chosen.chunks(50) {
            let mut args = vec!["branch", "-D", "--"];
            args.extend(group.iter().map(|branch| branch.name.as_str()));
            self.run(root, &args)?;
        }
        Ok(String::new())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::{tests::test_service, Mutation};

    fn repo() -> (tempfile::TempDir, tempfile::TempDir, GitService) {
        let (dir, remote) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let git = test_service();
        git.run(remote.path(), &["init", "--bare", "-b", "main"])
            .unwrap();
        git.run(dir.path(), &["init", "-b", "main"]).unwrap();
        for (key, value) in [("user.name", "Test"), ("user.email", "test@example.com")] {
            git.run(dir.path(), &["config", key, value]).unwrap();
        }
        let url = remote.path().to_str().unwrap();
        git.run(dir.path(), &["remote", "add", "origin", url])
            .unwrap();
        commit(&git, dir.path(), "base");
        git.run(dir.path(), &["push", "-u", "origin", "main"])
            .unwrap();
        (dir, remote, git)
    }
    fn commit(git: &GitService, root: &Path, name: &str) {
        git.run(root, &["commit", "--allow-empty", "-m", name])
            .unwrap();
    }
    fn delete(branches: Vec<BranchTip>) -> Mutation {
        Mutation {
            action: "branches_delete".into(),
            branches,
            ..Default::default()
        }
    }
    fn tip(branch: &StaleBranch) -> BranchTip {
        BranchTip {
            name: branch.name.clone(),
            oid: branch.oid.clone(),
        }
    }

    #[test]
    fn lists_merged_and_gone_branches_and_deletes_and_restores_them() {
        let (dir, _remote, git) = repo();
        let (root, path) = (dir.path(), dir.path().to_str().unwrap());
        // Squash-merged on the server: its remote branch is gone, its commit is not in main.
        git.run(root, &["switch", "-c", "squashed"]).unwrap();
        commit(&git, root, "squashed work");
        git.run(root, &["push", "-u", "origin", "squashed"])
            .unwrap();
        git.run(root, &["push", "origin", "--delete", "squashed"])
            .unwrap();
        git.run(root, &["switch", "-c", "active", "main"]).unwrap();
        commit(&git, root, "unfinished work");
        git.run(root, &["switch", "-c", "merged", "main"]).unwrap();
        commit(&git, root, "merged work");
        git.run(root, &["switch", "main"]).unwrap();
        git.run(root, &["merge", "--no-ff", "--no-edit", "merged"])
            .unwrap();
        // Merged too, but checked out in another worktree.
        let linked = tempfile::tempdir().unwrap();
        let folder = linked.path().join("linked");
        git.run(
            root,
            &["worktree", "add", "-b", "in-use", folder.to_str().unwrap()],
        )
        .unwrap();

        let found = git.stale_branches(path).unwrap();
        assert_eq!(found.base.as_deref(), Some("main"));
        let summary: Vec<_> = found
            .branches
            .iter()
            .map(|b| (b.name.as_str(), b.merged, b.gone, b.unmerged))
            .collect();
        assert_eq!(
            summary,
            [("merged", true, false, 0), ("squashed", false, true, 1)]
        );

        // Only listed branches, still where the list showed them, can be deleted.
        let active = git.text(root, &["rev-parse", "active"]).unwrap();
        for refused in [
            BranchTip {
                name: "active".into(),
                oid: active.clone(),
            },
            BranchTip {
                name: "merged".into(),
                oid: active,
            },
        ] {
            let error = git
                .mutate(path, delete(vec![tip(&found.branches[1]), refused]))
                .unwrap_err();
            assert_eq!(error.code, "stale_request");
        }
        assert!(git.mutate(path, delete(vec![])).is_err());
        assert_eq!(git.stale_branches(path).unwrap().branches.len(), 2);

        git.mutate(path, delete(found.branches.iter().map(tip).collect()))
            .unwrap();
        assert!(git.stale_branches(path).unwrap().branches.is_empty());
        let undo = git.snapshot(path).unwrap().undo.unwrap();
        assert_eq!(undo.label, "deletion of 2 branches");
        let request = Mutation {
            action: "undo".into(),
            value: Some(undo.id),
            ..Default::default()
        };
        git.mutate(path, request).unwrap();
        for branch in &found.branches {
            assert_eq!(
                git.text(root, &["rev-parse", &branch.name]).unwrap(),
                branch.oid
            );
        }
    }
}
