//! Undoing the last operation, `git bisect`, patches and recoverable discards.
//! Git is invoked directly with argument arrays; every commit ID is validated.
use crate::branch_cleanup::BranchTip;
use crate::git::{
    io_error, operation_state, validate_oid, validate_ref, AppError, GitService, Mutation,
    Reference, Result, Snapshot,
};
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

static NEXT_ID: AtomicU64 = AtomicU64::new(1);
/// Patches pasted or copied are text; anything larger belongs in a terminal.
const PATCH_LIMIT: usize = 5 * 1024 * 1024;

/// What an undo puts back.
#[derive(Clone, Debug)]
pub enum UndoKind {
    /// Move `branch` from `after` back to `before`. A soft reset keeps the
    /// index (undoing a reset); otherwise `reset --keep` keeps local changes.
    Head {
        branch: String,
        before: String,
        after: String,
        soft: bool,
        /// Commits a pull brought in are on the remote, so undoing it is safe
        /// even though the remote contains `after`.
        pulled: bool,
    },
    Branches(Vec<BranchTip>),
    /// `object` is the tag object itself, so annotated tags come back whole.
    Tag {
        name: String,
        object: String,
    },
}
#[derive(Clone, Debug)]
pub struct UndoEntry {
    pub id: u64,
    pub label: String,
    pub kind: UndoKind,
}
/// The undo the frontend may offer; `id` must come back with the request.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoInfo {
    pub id: String,
    pub label: String,
    pub detail: String,
}
/// Where refs stood before a mutation that can be undone.
pub(crate) enum Before {
    Head { branch: String, oid: String },
    Branches(Vec<BranchTip>),
    Tag { name: String, object: String },
    None,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bisect {
    /// The commit marked bad, and those marked good or skipped.
    pub bad: Option<String>,
    pub good: Vec<String>,
    pub skipped: Vec<String>,
    /// Commits that could still be the first bad one.
    pub remaining: u32,
    /// Set once only one candidate is left.
    pub first_bad: Option<String>,
    /// The commit checked out for testing.
    pub current: Option<String>,
}

/// Mutations that move the current branch and can be undone by moving it back.
fn head_label(action: &str, value: Option<&str>) -> Option<String> {
    Some(match action {
        "merge" => format!("merge {}", value.unwrap_or("branch")),
        "pull" | "pull_ff_only" => "pull".into(),
        "cherry_pick" | "cherry_pick_many" => "cherry-pick".into(),
        "revert" => "revert".into(),
        "rebase" => format!("rebase onto {}", value.unwrap_or("branch")),
        "rebase_interactive" => "rewrite of commits".into(),
        "commit_reword" => "message edit".into(),
        "commit_fixup" => "added changes".into(),
        "reset_to" => "reset".into(),
        _ => return None,
    })
}
fn short(oid: &str) -> &str {
    &oid[..oid.len().min(7)]
}

impl GitService {
    fn head_oid(&self, root: &Path) -> Option<String> {
        self.text(root, &["rev-parse", "--verify", "--quiet", "HEAD"])
            .ok()
            .filter(|oid| !oid.is_empty())
    }
    pub(crate) fn undo_before(&self, root: &Path, request: &Mutation) -> Before {
        let value = request.value.as_deref().unwrap_or("");
        if head_label(&request.action, request.value.as_deref()).is_some() {
            let branch = self.text(root, &["symbolic-ref", "--quiet", "--short", "HEAD"]);
            // Picked onto another branch, which becomes the current one: undo moves it back.
            let target = request
                .target
                .as_deref()
                .filter(|_| matches!(request.action.as_str(), "cherry_pick" | "cherry_pick_many"))
                .filter(|target| {
                    !target.is_empty()
                        && validate_ref(target).is_ok()
                        && branch.as_deref().map_or(true, |branch| branch != *target)
                });
            if let Some(target) = target {
                let oid = self
                    .text(
                        root,
                        &[
                            "rev-parse",
                            "--verify",
                            "--quiet",
                            &format!("refs/heads/{target}"),
                        ],
                    )
                    .ok()
                    .filter(|oid| !oid.is_empty())
                    // A branch made for the pick: undo takes it back to where it began.
                    .or_else(|| {
                        request
                            .base
                            .clone()
                            .filter(|base| validate_oid(base).is_ok())
                    });
                return oid.map_or(Before::None, |oid| Before::Head {
                    branch: target.to_string(),
                    oid,
                });
            }
            return match (branch, self.head_oid(root)) {
                (Ok(branch), Some(oid)) => Before::Head { branch, oid },
                _ => Before::None,
            };
        }
        let lookup = |name: String| {
            self.text(root, &["rev-parse", "--verify", "--quiet", &name])
                .ok()
                .filter(|oid| !oid.is_empty())
        };
        match request.action.as_str() {
            "branch_delete" if validate_ref(value).is_ok() => lookup(format!("refs/heads/{value}"))
                .map_or(Before::None, |oid| {
                    Before::Branches(vec![BranchTip {
                        name: value.into(),
                        oid,
                    }])
                }),
            // Deleting checks that every branch is still at its listed commit.
            "branches_delete" => Before::Branches(request.branches.clone()),
            "tag_delete" if validate_ref(value).is_ok() => lookup(format!("refs/tags/{value}"))
                .map_or(Before::None, |object| Before::Tag {
                    name: value.into(),
                    object,
                }),
            _ => Before::None,
        }
    }
    /// After a successful mutation, remember how to undo it. Only the latest
    /// operation is kept, like GitHub Desktop's single undo.
    pub(crate) fn undo_record(
        &self,
        root: &Path,
        action: &str,
        value: Option<&str>,
        before: Before,
    ) {
        let Ok(mut journal) = self.undo.lock() else {
            return;
        };
        let entry = match before {
            Before::None => return,
            Before::Head { branch, oid } => {
                let git_dir = self
                    .text(root, &["rev-parse", "--absolute-git-dir"])
                    .map(PathBuf::from);
                let stopped = git_dir.map_or(true, |dir| operation_state(&dir).is_some());
                let now = self.text(root, &["symbolic-ref", "--quiet", "--short", "HEAD"]);
                match (stopped, now, self.head_oid(root)) {
                    (false, Ok(now), Some(after)) if now == branch && after != oid => UndoEntry {
                        id: NEXT_ID.fetch_add(1, Ordering::Relaxed),
                        label: head_label(action, value).unwrap_or_default(),
                        kind: UndoKind::Head {
                            branch,
                            before: oid,
                            after,
                            // After adding changes to a commit, the working files
                            // hold them too; a soft reset brings them back staged.
                            soft: matches!(action, "reset_to" | "commit_fixup"),
                            pulled: matches!(action, "pull" | "pull_ff_only"),
                        },
                    },
                    // Stopped on conflicts, or nothing moved: nothing to undo.
                    _ => {
                        journal.remove(root);
                        return;
                    }
                }
            }
            Before::Branches(branches) => UndoEntry {
                id: NEXT_ID.fetch_add(1, Ordering::Relaxed),
                label: match &branches[..] {
                    [only] => format!("deletion of branch {}", only.name),
                    all => format!("deletion of {} branches", all.len()),
                },
                kind: UndoKind::Branches(branches),
            },
            Before::Tag { name, object } => UndoEntry {
                id: NEXT_ID.fetch_add(1, Ordering::Relaxed),
                label: format!("deletion of tag {name}"),
                kind: UndoKind::Tag { name, object },
            },
        };
        journal.insert(root.to_path_buf(), entry);
    }
    fn undo_applies(entry: &UndoEntry, branch: &str, references: &[Reference]) -> bool {
        let has = |name: String| references.iter().any(|r| r.name == name);
        match &entry.kind {
            UndoKind::Head {
                branch: on, after, ..
            } => {
                on == branch
                    && references
                        .iter()
                        .any(|r| r.name == format!("refs/heads/{on}") && r.oid == *after)
            }
            UndoKind::Branches(branches) => branches
                .iter()
                .all(|branch| !has(format!("refs/heads/{}", branch.name))),
            UndoKind::Tag { name, .. } => !has(format!("refs/tags/{name}")),
        }
    }
    pub(crate) fn undo_info(
        &self,
        root: &Path,
        branch: &str,
        references: &[Reference],
    ) -> Option<UndoInfo> {
        let journal = self.undo.lock().ok()?;
        let entry = journal.get(root)?;
        if !Self::undo_applies(entry, branch, references) {
            return None;
        }
        let detail = match &entry.kind {
            UndoKind::Head { branch, before, .. } => format!(
                "Moves {branch} back to {}. Your working changes are kept.",
                short(before)
            ),
            UndoKind::Branches(branches) => match &branches[..] {
                [only] => format!("Recreates {} at {}.", only.name, short(&only.oid)),
                all => format!(
                    "Recreates {}.",
                    all.iter()
                        .map(|branch| branch.name.as_str())
                        .collect::<Vec<_>>()
                        .join(", ")
                ),
            },
            UndoKind::Tag { name, .. } => format!("Recreates the local tag {name}."),
        };
        Some(UndoInfo {
            id: entry.id.to_string(),
            label: entry.label.clone(),
            detail,
        })
    }
    /// Undo the recorded operation named by `id`, if it still applies.
    pub(crate) fn undo(&self, root: &Path, snapshot: &Snapshot, id: &str) -> Result<String> {
        let entry = self
            .undo
            .lock()
            .map_err(io_error)?
            .get(root)
            .cloned()
            .filter(|entry| entry.id.to_string() == id)
            .ok_or_else(|| {
                AppError::new(
                    "stale_request",
                    "There is nothing to undo. Refresh and try again.",
                )
            })?;
        if snapshot.operation.is_some() {
            return Err(AppError::new(
                "operation_in_progress",
                "Finish or abort the current Git operation first.",
            ));
        }
        if !Self::undo_applies(&entry, &snapshot.branch, &snapshot.references) {
            return Err(AppError::new(
                "stale_request",
                "The repository changed since then, so this can no longer be undone.",
            ));
        }
        let output = match &entry.kind {
            UndoKind::Head {
                before,
                after,
                soft,
                pulled,
                ..
            } => {
                validate_oid(before)?;
                // Moving forward (undoing a reset) drops nothing; otherwise the
                // commits being dropped must not be on a remote, except pulled ones.
                let forward = self
                    .run(root, &["merge-base", "--is-ancestor", after, before])
                    .is_ok();
                if !pulled && !forward {
                    let pushed = self.text(
                        root,
                        &[
                            "for-each-ref",
                            "--contains",
                            after,
                            "--format=%(refname)",
                            "refs/remotes",
                        ],
                    )?;
                    if !pushed.is_empty() {
                        return Err(AppError::new(
                            "already_pushed",
                            "This has already been pushed. Revert it instead, so everyone keeps the same history.",
                        ));
                    }
                }
                // --keep refuses instead of overwriting local changes.
                let mode = if *soft { "--soft" } else { "--keep" };
                self.text(root, &["reset", mode, before])?
            }
            UndoKind::Branches(branches) => {
                for branch in branches {
                    validate_ref(&branch.name)?;
                    validate_oid(&branch.oid)?;
                    self.run(root, &["branch", &branch.name, &branch.oid])?;
                }
                String::new()
            }
            UndoKind::Tag { name, object } => {
                validate_ref(name)?;
                validate_oid(object)?;
                // The empty old value makes Git refuse if the tag exists again.
                let reference = format!("refs/tags/{name}");
                self.text(root, &["update-ref", &reference, object, ""])?
            }
        };
        self.undo.lock().map_err(io_error)?.remove(root);
        Ok(output)
    }

    pub(crate) fn bisect_state(&self, root: &Path, git_dir: &Path) -> Option<Bisect> {
        if !git_dir.join("BISECT_START").exists() {
            return None;
        }
        let refs = self
            .text(
                root,
                &[
                    "for-each-ref",
                    "--format=%(refname) %(objectname)",
                    "refs/bisect",
                ],
            )
            .unwrap_or_default();
        let mut bisect = Bisect {
            bad: None,
            good: vec![],
            skipped: vec![],
            remaining: 0,
            first_bad: None,
            current: self.head_oid(root),
        };
        for line in refs.lines() {
            let Some((name, oid)) = line.split_once(' ') else {
                continue;
            };
            let name = name.trim_start_matches("refs/bisect/");
            if name == "bad" {
                bisect.bad = Some(oid.into());
            } else if name.starts_with("good-") {
                bisect.good.push(oid.into());
            } else if name.starts_with("skip-") {
                bisect.skipped.push(oid.into());
            }
        }
        if let Some(bad) = bisect.bad.clone() {
            if !bisect.good.is_empty() {
                let mut args = vec!["rev-list", "--count", bad.as_str(), "--not"];
                args.extend(bisect.good.iter().map(String::as_str));
                bisect.remaining = self
                    .text(root, &args)
                    .ok()
                    .and_then(|count| count.parse().ok())
                    .unwrap_or(0);
                if bisect.remaining == 1 {
                    bisect.first_bad = Some(bad);
                }
            }
        }
        Some(bisect)
    }
    pub(crate) fn bisect(
        &self,
        root: &Path,
        snapshot: &Snapshot,
        request: &Mutation,
    ) -> Result<String> {
        let action = request.action.as_str();
        if action == "bisect_start" {
            if snapshot.bisect.is_some() {
                return Err(AppError::new(
                    "invalid_request",
                    "A bisect is already in progress.",
                ));
            }
            if snapshot.files.iter().any(|file| file.index != "?") {
                return Err(AppError::new(
                    "invalid_request",
                    "Commit or stash your changes before bisecting.",
                ));
            }
            let good = request.value.as_deref().unwrap_or("");
            validate_oid(good)?;
            let bad = match request.base.as_deref() {
                Some(bad) => bad.to_owned(),
                None => self.head_oid(root).ok_or_else(|| {
                    AppError::new("invalid_request", "This repository has no commits.")
                })?,
            };
            validate_oid(&bad)?;
            if good == bad
                || self
                    .run(root, &["merge-base", "--is-ancestor", good, &bad])
                    .is_err()
            {
                return Err(AppError::new(
                    "invalid_request",
                    "Choose a good commit that is older than the bad one, on the same history.",
                ));
            }
            return self.text(root, &["bisect", "start", &bad, good, "--"]);
        }
        if snapshot.bisect.is_none() {
            return Err(AppError::new(
                "invalid_request",
                "No bisect is in progress.",
            ));
        }
        let step = match action {
            "bisect_good" => "good",
            "bisect_bad" => "bad",
            "bisect_skip" => "skip",
            "bisect_reset" => "reset",
            _ => {
                return Err(AppError::new(
                    "invalid_request",
                    "Unsupported Git operation",
                ))
            }
        };
        self.text(root, &["bisect", step])
    }

    /// A commit as an email-style patch, as `git format-patch` writes it.
    pub fn commit_patch(&self, path: &str, oid: &str) -> Result<String> {
        let root = self.root(path)?;
        validate_oid(oid)?;
        let parents = self
            .text(&root, &["rev-list", "--parents", "-n", "1", oid, "--"])
            .map_err(|_| AppError::new("invalid_oid", "That commit no longer exists."))?;
        if parents.split_whitespace().count() > 2 {
            return Err(AppError::new(
                "invalid_request",
                "Merge commits cannot be exported as a patch.",
            ));
        }
        let bytes = self.run(
            &root,
            &[
                "format-patch",
                "-1",
                "--stdout",
                "--binary",
                "--no-signature",
                oid,
            ],
        )?;
        if bytes.len() > PATCH_LIMIT {
            return Err(AppError::new(
                "too_large",
                "This patch is over 5 MB. Use git format-patch in a terminal.",
            ));
        }
        String::from_utf8(bytes).map_err(|_| {
            AppError::new(
                "invalid_request",
                "This commit's patch is not text. Use git format-patch in a terminal.",
            )
        })
    }
    /// Apply a pasted patch to the working files, all or nothing. Git refuses
    /// paths outside the repository or beyond symbolic links.
    pub(crate) fn apply_patch(&self, root: &Path, patch: &str) -> Result<String> {
        if patch.len() > PATCH_LIMIT {
            return Err(AppError::new("too_large", "Patches are limited to 5 MB."));
        }
        if !patch.starts_with("diff --git ") && !patch.contains("\ndiff --git ") {
            return Err(AppError::new(
                "invalid_request",
                "Paste a patch made by Git: it should contain diff --git lines.",
            ));
        }
        self.run_with_input_and_index(
            root,
            &["apply", "--whitespace=nowarn", "-"],
            None,
            Some(patch.as_bytes()),
            false,
            &[],
        )
        .map_err(|error| {
            AppError::new(
                "patch_failed",
                format!(
                    "The patch does not apply to your files, so nothing was changed. {}",
                    error.message
                ),
            )
        })?;
        Ok(String::new())
    }

    /// Move a working file to the system Trash (Recycle Bin) so a discard can
    /// be recovered, as GitHub Desktop does.
    pub(crate) fn discard_to_trash(&self, file: &Path) -> Result<()> {
        if let Some(dir) = self.trash_dir.lock().map_err(io_error)?.clone() {
            let name = format!(
                "{}-{}",
                NEXT_ID.fetch_add(1, Ordering::Relaxed),
                file.file_name()
                    .map(|name| name.to_string_lossy())
                    .unwrap_or_default()
            );
            return std::fs::rename(file, dir.join(name)).map_err(io_error);
        }
        trash::delete(file).map_err(|error| {
            AppError::new(
                "trash_failed",
                format!(
                    "Could not move {} to the {}, so nothing was discarded: {error}",
                    file.display(),
                    if cfg!(windows) {
                        "Recycle Bin"
                    } else {
                        "Trash"
                    }
                ),
            )
        })
    }
}
