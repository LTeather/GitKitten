//! Commit checkbox selections without disturbing unchecked staging or the worktree.
use crate::git::{io_error, validate_oid, AppError, GitService, Result, Snapshot};
use serde::Deserialize;
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
};

struct IndexLock {
    path: PathBuf,
    file: Option<File>,
    owned: bool,
}
impl IndexLock {
    fn acquire(index: &Path) -> Result<Self> {
        let mut name = index.as_os_str().to_owned();
        name.push(".lock");
        let path = PathBuf::from(name);
        let file = OpenOptions::new().write(true).create_new(true).open(&path)
            .map_err(|error| AppError::new("index_locked", format!("Unable to lock the Git index. Finish any other Git operation and retry: {error}")))?;
        Ok(Self {
            path,
            file: Some(file),
            owned: true,
        })
    }
    fn install(&mut self, prepared: &Path, destination: &Path) -> Result<()> {
        let mut file = self
            .file
            .take()
            .ok_or_else(|| AppError::new("index_locked", "Index lock was already closed."))?;
        file.write_all(&fs::read(prepared).map_err(io_error)?)
            .map_err(io_error)?;
        file.sync_all().map_err(io_error)?;
        drop(file);
        fs::rename(&self.path, destination).map_err(io_error)?;
        self.owned = false;
        Ok(())
    }
}
impl Drop for IndexLock {
    fn drop(&mut self) {
        self.file.take();
        if self.owned {
            let _ = fs::remove_file(&self.path);
        }
    }
}

/// Changes of one selected file to leave out of the commit. Hunks are named by
/// their exact text (from the `@@` line) as the user saw it in the working diff.
#[derive(Deserialize)]
pub struct HunkExclusion {
    pub path: String,
    /// Whole hunks to leave out.
    pub exclude: Vec<String>,
    /// Individual lines to leave out of otherwise included hunks.
    #[serde(default)]
    pub lines: Vec<LineExclusion>,
}

/// Lines of one hunk to leave out, by position in the hunk text: the `@@` line
/// is 0, so its first body line is 1. Each must be an added or removed line.
#[derive(Deserialize)]
pub struct LineExclusion {
    pub hunk: String,
    pub lines: Vec<usize>,
}

/// One body line of a hunk with its optional "\ No newline" marker.
struct HunkLine<'a> {
    index: usize,
    text: &'a str,
    marker: Option<&'a str>,
}

/// Rewrite a hunk without the excluded lines, as `git add -p` does when a hunk
/// is edited: an excluded addition is dropped and an excluded removal becomes
/// context. Within a block of changes the n-th removal pairs with the n-th
/// addition (as the split view shows them), and a block with exclusions is
/// written pair by pair, so a kept original line stays where its pair was.
/// Returns `None` when no change is left. Line counts in the `@@` line go
/// stale; the patch is applied with `--recount`.
fn edit_hunk(hunk: &str, excluded: &HashSet<usize>) -> Option<String> {
    let raw: Vec<&str> = hunk.split('\n').collect();
    let mut body: Vec<HunkLine> = vec![];
    for (index, text) in raw.iter().enumerate().skip(1) {
        match body.last_mut() {
            Some(last) if text.starts_with('\\') => last.marker = Some(text),
            _ => body.push(HunkLine {
                index,
                text,
                marker: None,
            }),
        }
    }
    let mut out = vec![raw[0].to_string()];
    let mut changed = false;
    let emit = |line: &HunkLine, text: String, out: &mut Vec<String>| {
        out.push(text);
        out.extend(line.marker.map(str::to_owned));
    };
    let mut at = 0;
    while at < body.len() {
        if !body[at].text.starts_with(['+', '-']) {
            emit(&body[at], body[at].text.to_string(), &mut out);
            at += 1;
            continue;
        }
        let end = (at..body.len())
            .find(|&i| !body[i].text.starts_with(['+', '-']))
            .unwrap_or(body.len());
        let block = &body[at..end];
        let removed: Vec<&HunkLine> = block.iter().filter(|l| l.text.starts_with('-')).collect();
        let added: Vec<&HunkLine> = block.iter().filter(|l| l.text.starts_with('+')).collect();
        let edited = block.iter().any(|line| excluded.contains(&line.index));
        if !edited {
            changed = true;
            for line in block {
                emit(line, line.text.to_string(), &mut out);
            }
        } else {
            for pair in 0..removed.len().max(added.len()) {
                if let Some(line) = removed.get(pair) {
                    if excluded.contains(&line.index) {
                        emit(line, format!(" {}", &line.text[1..]), &mut out);
                    } else {
                        changed = true;
                        emit(line, line.text.to_string(), &mut out);
                    }
                }
                if let Some(line) = added.get(pair) {
                    if !excluded.contains(&line.index) {
                        changed = true;
                        emit(line, line.text.to_string(), &mut out);
                    }
                }
            }
        }
        at = end;
    }
    changed.then(|| out.join("\n"))
}

/// Rewrite a hunk so that reverse-applying it to the working file removes only
/// the chosen lines. Every other change counts as already made: its removals
/// are dropped and its additions become context. Pairs within a block match
/// `edit_hunk`, so a restored line returns to its pair's place. `None` when no
/// chosen change is in the hunk.
fn discard_hunk(hunk: &str, chosen: &HashSet<usize>) -> Option<String> {
    let raw: Vec<&str> = hunk.split('\n').collect();
    let mut body: Vec<HunkLine> = vec![];
    for (index, text) in raw.iter().enumerate().skip(1) {
        match body.last_mut() {
            Some(last) if text.starts_with('\\') => last.marker = Some(text),
            _ => body.push(HunkLine {
                index,
                text,
                marker: None,
            }),
        }
    }
    let mut out = vec![raw[0].to_string()];
    let mut changed = false;
    let emit = |line: &HunkLine, text: String, out: &mut Vec<String>| {
        out.push(text);
        out.extend(line.marker.map(str::to_owned));
    };
    let mut at = 0;
    while at < body.len() {
        if !body[at].text.starts_with(['+', '-']) {
            emit(&body[at], body[at].text.to_string(), &mut out);
            at += 1;
            continue;
        }
        let end = (at..body.len())
            .find(|&i| !body[i].text.starts_with(['+', '-']))
            .unwrap_or(body.len());
        let block = &body[at..end];
        let removed: Vec<&HunkLine> = block.iter().filter(|l| l.text.starts_with('-')).collect();
        let added: Vec<&HunkLine> = block.iter().filter(|l| l.text.starts_with('+')).collect();
        for pair in 0..removed.len().max(added.len()) {
            if let Some(line) = removed.get(pair) {
                if chosen.contains(&line.index) {
                    changed = true;
                    emit(line, line.text.to_string(), &mut out);
                }
            }
            if let Some(line) = added.get(pair) {
                if chosen.contains(&line.index) {
                    changed = true;
                    emit(line, line.text.to_string(), &mut out);
                } else {
                    emit(line, format!(" {}", &line.text[1..]), &mut out);
                }
            }
        }
        at = end;
    }
    changed.then(|| out.join("\n"))
}

/// Discard chosen lines of a tracked file's working changes, leaving its other
/// changes and Git's index alone. The caller holds the repository lock.
pub fn discard(
    git: &GitService,
    root: &Path,
    snapshot: &Snapshot,
    path: &str,
    lines: &[LineExclusion],
) -> Result<String> {
    let file = snapshot
        .files
        .iter()
        .find(|file| file.path == path)
        .ok_or_else(|| {
            AppError::new(
                "stale_selection",
                "The file is no longer in the change list. Refresh and retry.",
            )
        })?;
    if file.index == "?" || file.original_path.is_some() || file.worktree == "D" {
        return Err(AppError::new(
            "invalid_request",
            format!("{path} cannot be discarded in parts. Discard the whole file instead."),
        ));
    }
    let stale = || {
        AppError::new(
            "stale_selection",
            format!("{path} changed since you chose its lines. Review the file and try again."),
        )
    };
    let literal = format!(":(literal){path}");
    let bytes = git.run(
        root,
        &[
            // ASCII headers, so a file name that is not UTF-8 cannot garble the patch.
            "-c",
            "core.quotePath=true",
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--no-renames",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            "HEAD",
            "--",
            &literal,
        ],
    )?;
    let text = std::str::from_utf8(&bytes).map_err(|_| stale())?;
    let (header, hunks) = split_hunks(text);
    if hunks.is_empty()
        || header.lines().any(|line| {
            line.starts_with("new file mode")
                || line.starts_with("deleted file mode")
                || line.starts_with("Binary files ")
        })
    {
        return Err(AppError::new(
            "invalid_request",
            format!("{path} cannot be discarded in parts. Discard the whole file instead."),
        ));
    }
    let mut patch = header;
    for hunk in &hunks {
        let chosen: HashSet<usize> = lines
            .iter()
            .filter(|item| item.hunk == *hunk)
            .flat_map(|item| item.lines.iter().copied())
            .collect();
        if chosen.is_empty() {
            continue;
        }
        let body: Vec<&str> = hunk.split('\n').collect();
        if chosen.iter().any(|&index| {
            index == 0
                || !body
                    .get(index)
                    .is_some_and(|line| line.starts_with(['+', '-']))
        }) {
            return Err(stale());
        }
        if let Some(rewritten) = discard_hunk(hunk, &chosen) {
            patch.push('\n');
            patch.push_str(&rewritten);
        }
    }
    if lines.iter().any(|item| !hunks.contains(&item.hunk)) {
        return Err(stale());
    }
    if !patch.contains("\n@@ ") {
        return Err(AppError::new("invalid_request", "Choose lines to discard."));
    }
    patch.push('\n');
    let git_dir = git.text(root, &["rev-parse", "--absolute-git-dir"])?;
    let temporary = tempfile::Builder::new()
        .prefix("gitkitten-discard-")
        .tempdir_in(git_dir)
        .map_err(io_error)?;
    let file = temporary.path().join("discard.patch");
    fs::write(&file, patch).map_err(io_error)?;
    let file = file.to_string_lossy();
    // Without --index or --cached, apply touches only the working file.
    git.run(
        root,
        &["apply", "-R", "--recount", "--whitespace=nowarn", &file],
    )?;
    Ok(String::new())
}

/// Split a unified diff into its file header and hunks. Hunk text runs from an
/// `@@` line up to the next one, joined with `\n`, matching `splitHunks` in diff.ts.
pub fn split_hunks(text: &str) -> (String, Vec<String>) {
    let mut lines: Vec<&str> = text.split('\n').collect();
    if lines.last() == Some(&"") {
        lines.pop();
    }
    let mut header = vec![];
    let mut hunks: Vec<Vec<&str>> = vec![];
    for line in lines {
        if line.starts_with("@@ ") {
            hunks.push(vec![line]);
        } else if let Some(hunk) = hunks.last_mut() {
            hunk.push(line);
        } else {
            header.push(line);
        }
    }
    (
        header.join("\n"),
        hunks.into_iter().map(|hunk| hunk.join("\n")).collect(),
    )
}

/// Build a patch of `path`'s HEAD-to-worktree changes without the excluded hunks.
/// Returns `None` when nothing is excluded, so the whole file can be added.
fn partial_patch(
    git: &GitService,
    root: &Path,
    path: &str,
    exclude: &[String],
    lines: &[LineExclusion],
) -> Result<Option<String>> {
    if exclude.is_empty() && lines.is_empty() {
        return Ok(None);
    }
    let stale = || {
        AppError::new(
            "stale_selection",
            format!("{path} changed since you chose its hunks. Review the file and try again."),
        )
    };
    let literal = format!(":(literal){path}");
    let bytes = git.run(
        root,
        &[
            // ASCII headers, so a file name that is not UTF-8 cannot garble the patch.
            "-c",
            "core.quotePath=true",
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--no-renames",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            "HEAD",
            "--",
            &literal,
        ],
    )?;
    let text = std::str::from_utf8(&bytes).map_err(|_| stale())?;
    let (header, hunks) = split_hunks(text);
    if hunks.is_empty()
        || header.lines().any(|line| {
            line.starts_with("new file mode")
                || line.starts_with("deleted file mode")
                || line.starts_with("Binary files ")
        })
    {
        return Err(AppError::new(
            "invalid_request",
            format!("{path} cannot be committed in parts. Select the whole file."),
        ));
    }
    if exclude
        .iter()
        .chain(lines.iter().map(|item| &item.hunk))
        .any(|hunk| !hunks.contains(hunk))
    {
        return Err(stale());
    }
    let mut kept = vec![];
    for hunk in hunks.iter().filter(|hunk| !exclude.contains(hunk)) {
        let excluded: HashSet<usize> = lines
            .iter()
            .filter(|item| item.hunk == *hunk)
            .flat_map(|item| item.lines.iter().copied())
            .collect();
        if excluded.is_empty() {
            kept.push(hunk.clone());
            continue;
        }
        // Only added or removed lines can be left out.
        let body: Vec<&str> = hunk.split('\n').collect();
        if excluded.iter().any(|&index| {
            index == 0
                || !body
                    .get(index)
                    .is_some_and(|line| line.starts_with(['+', '-']))
        }) {
            return Err(stale());
        }
        kept.extend(edit_hunk(hunk, &excluded));
    }
    if kept.is_empty() {
        return Err(AppError::new(
            "invalid_request",
            format!("Choose at least one change in {path}, or leave the file out."),
        ));
    }
    let mut patch = header;
    for hunk in kept {
        patch.push('\n');
        patch.push_str(&hunk);
    }
    patch.push('\n');
    Ok(Some(patch))
}

/// The chosen changes in a temporary index on top of HEAD, beside a copy of the
/// real index. The real index stays locked until `finish` replaces it.
struct Prepared {
    lock: IndexLock,
    index: PathBuf,
    temporary: tempfile::TempDir,
    /// Literal pathspecs of every chosen file.
    selected: Vec<String>,
}
impl Prepared {
    fn selected_index(&self) -> PathBuf {
        self.temporary.path().join("selected-index")
    }
    /// HEAD now contains only the chosen files. Update those paths in the saved
    /// real index, leaving every unchecked index entry at its original contents.
    fn finish(mut self, git: &GitService, root: &Path) -> Result<()> {
        let preserved = self.temporary.path().join("preserved-index");
        let mut reconcile = || -> Result<()> {
            // With no paths, `reset HEAD --` would reset everything; a message-only
            // amend changes no file, so the saved index needs no update.
            if !self.selected.is_empty() {
                let mut reset = vec!["reset", "--quiet", "HEAD", "--"];
                reset.extend(self.selected.iter().map(String::as_str));
                git.run_with_index(root, &reset, Some(&preserved))?;
            }
            self.lock.install(&preserved, &self.index)
        };
        reconcile().map_err(|error| {
            let oid = git
                .text(root, &["rev-parse", "--short", "HEAD"])
                .unwrap_or_default();
            AppError::new("commit_index_refresh", format!("Commit {oid} was created, but its index could not be refreshed: {}. Refresh the repository before retrying; do not create the commit again.", error.message))
        })
    }
}

fn prepare(
    git: &GitService,
    root: &Path,
    snapshot: &Snapshot,
    paths: &[String],
    exclusions: &[HunkExclusion],
) -> Result<Prepared> {
    if snapshot.files.iter().any(|file| file.conflicted()) {
        return Err(AppError::new(
            "conflicts",
            "Resolve all conflicts before committing.",
        ));
    }
    let mut seen = HashSet::new();
    let mut selected = vec![];
    let mut whole = vec![];
    let mut patches = vec![];
    for exclusion in exclusions {
        let partial = snapshot
            .files
            .iter()
            .find(|file| file.path == exclusion.path);
        if !paths.contains(&exclusion.path)
            || partial.is_none_or(|file| file.original_path.is_some() || file.index == "?")
        {
            return Err(AppError::new(
                "invalid_request",
                format!("{} cannot be committed in parts.", exclusion.path),
            ));
        }
    }
    for path in paths {
        let exclude = exclusions.iter().find(|exclusion| exclusion.path == *path);
        let patch = partial_patch(
            git,
            root,
            path,
            exclude.map_or(&[][..], |item| &item.exclude[..]),
            exclude.map_or(&[][..], |item| &item.lines[..]),
        )?;
        let file = snapshot
            .files
            .iter()
            .find(|file| file.path == *path)
            .ok_or_else(|| {
                AppError::new(
                    "stale_selection",
                    "A selected file is no longer in the change list. Refresh and retry.",
                )
            })?;
        for path in std::iter::once(&file.path).chain(file.original_path.iter()) {
            if seen.insert(path.clone()) {
                selected.push(format!(":(literal){path}"));
                if patch.is_none() {
                    whole.push(format!(":(literal){path}"));
                }
            }
        }
        patches.extend(patch);
    }
    let git_dir = git.text(root, &["rev-parse", "--absolute-git-dir"])?;
    let index = PathBuf::from(git.text(
        root,
        &["rev-parse", "--path-format=absolute", "--git-path", "index"],
    )?);
    let lock = IndexLock::acquire(&index)?;
    let temporary = tempfile::Builder::new()
        .prefix("gitkitten-commit-")
        .tempdir_in(git_dir)
        .map_err(io_error)?;
    let selected_index = temporary.path().join("selected-index");
    let preserved_index = temporary.path().join("preserved-index");
    if index.exists() {
        fs::copy(&index, &preserved_index).map_err(io_error)?;
    } else {
        git.run_with_index(root, &["read-tree", "--empty"], Some(&preserved_index))?;
    }

    if git
        .run(root, &["rev-parse", "--verify", "HEAD^{commit}"])
        .is_ok()
    {
        git.run_with_index(root, &["read-tree", "HEAD"], Some(&selected_index))?;
    } else {
        git.run_with_index(root, &["read-tree", "--empty"], Some(&selected_index))?;
    }
    if !whole.is_empty() {
        let mut add = vec!["add", "--"];
        add.extend(whole.iter().map(String::as_str));
        git.run_with_index(root, &add, Some(&selected_index))?;
    }
    for (number, patch) in patches.iter().enumerate() {
        let file = temporary.path().join(format!("partial-{number}.patch"));
        fs::write(&file, patch).map_err(io_error)?;
        let file = file.to_string_lossy();
        git.run_with_index(
            root,
            &[
                "apply",
                "--cached",
                "--recount",
                "--whitespace=nowarn",
                &file,
            ],
            Some(&selected_index),
        )?;
    }
    Ok(Prepared {
        lock,
        index,
        temporary,
        selected,
    })
}

#[derive(Clone, Copy, Default)]
pub struct CommitOptions {
    /// Replace the latest commit instead of adding one.
    pub amend: bool,
    /// Leave out the pre-commit and commit-msg hooks.
    pub skip_hooks: bool,
    /// Add a `Signed-off-by` trailer for the committer, as `git commit --signoff` does.
    pub sign_off: bool,
}

/// The caller already holds GitKitten's per-repository mutation lock.
pub fn commit(
    git: &GitService,
    root: &Path,
    snapshot: &Snapshot,
    message: &str,
    paths: &[String],
    exclusions: &[HunkExclusion],
    options: CommitOptions,
) -> Result<String> {
    // Amending may change only the message, so it needs no files.
    if message.trim().is_empty() || (paths.is_empty() && !options.amend) {
        return Err(AppError::new(
            "invalid_request",
            "Enter a summary and select at least one file.",
        ));
    }
    let prepared = prepare(git, root, snapshot, paths, exclusions)?;
    let mut commit = vec!["-c", "core.editor=true", "commit"];
    if options.amend {
        commit.push("--amend");
    }
    if options.skip_hooks {
        commit.push("--no-verify");
    }
    if options.sign_off {
        commit.push("--signoff");
    }
    commit.extend(["-m", message]);
    let output = git.run_with_index(root, &commit, Some(&prepared.selected_index()))?;
    prepared.finish(git, root)?;
    Ok(String::from_utf8_lossy(&output).trim_end().into())
}

/// Add the chosen changes to `target`, an unpushed commit on the current branch,
/// as if they had been part of it all along. The change is applied to that commit
/// and to every later one in temporary indexes, so working files are untouched
/// and a conflict leaves everything as it was. The caller holds the mutation lock.
pub fn fixup(
    git: &GitService,
    root: &Path,
    snapshot: &Snapshot,
    target: &str,
    paths: &[String],
    exclusions: &[HunkExclusion],
) -> Result<String> {
    validate_oid(target)?;
    let invalid = |message: &str| AppError::new("invalid_request", message);
    if paths.is_empty() {
        return Err(invalid("Select at least one file."));
    }
    let branch = git
        .text(root, &["symbolic-ref", "--quiet", "HEAD"])
        .map_err(|_| invalid("Check out a branch to change its commits."))?;
    let head = git.text(root, &["rev-parse", "--verify", "HEAD"])?;
    if git
        .run(root, &["merge-base", "--is-ancestor", target, &head])
        .is_err()
    {
        return Err(invalid(
            "Choose a commit from the current branch's history.",
        ));
    }
    let pushed = git.text(
        root,
        &[
            "for-each-ref",
            "--contains",
            target,
            "--format=%(refname)",
            "refs/remotes",
        ],
    )?;
    if !pushed.is_empty() {
        return Err(AppError::new(
            "already_pushed",
            "This commit has already been pushed. Commit your changes separately, so everyone keeps the same history.",
        ));
    }
    let prepared = prepare(git, root, snapshot, paths, exclusions)?;
    let write_tree = |index: &Path| -> Result<String> {
        let tree = git.run_with_index(root, &["write-tree"], Some(index))?;
        Ok(String::from_utf8_lossy(&tree).trim().to_owned())
    };
    let tree = write_tree(&prepared.selected_index())?;
    let patch = git.run(
        root,
        &[
            "diff-tree",
            "-r",
            "-p",
            "--binary",
            "--full-index",
            "--no-renames",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            &head,
            &tree,
        ],
    )?;
    if patch.is_empty() {
        return Err(invalid("The selected files have no changes to add."));
    }
    let file = prepared.temporary.path().join("fixup.patch");
    fs::write(&file, patch).map_err(io_error)?;
    let file = file.to_string_lossy();
    let range = format!("{target}..{head}");
    let later = git.text(
        root,
        &[
            "rev-list",
            "--topo-order",
            "--reverse",
            "--ancestry-path",
            &range,
        ],
    )?;
    let scratch = prepared.temporary.path().join("fixup-index");
    let mut rewritten: HashMap<String, String> = HashMap::new();
    for oid in std::iter::once(target).chain(later.lines()) {
        // At the tip the result is exactly what was chosen.
        let changed = if oid == head {
            tree.clone()
        } else {
            git.run_with_index(root, &["read-tree", oid], Some(&scratch))?;
            git.run_with_index(
                root,
                &["apply", "--cached", "--3way", "--whitespace=nowarn", &file],
                Some(&scratch),
            )
            .map_err(|_| {
                AppError::new(
                    "fixup_conflict",
                    format!(
                        "These changes do not fit into {} because other commits changed the same lines or files. Nothing was changed; commit them separately instead.",
                        &target[..7]
                    ),
                )
            })?;
            write_tree(&scratch)?
        };
        let copy = git.recommit(root, oid, None, Some(&changed), &rewritten)?;
        rewritten.insert(oid.to_owned(), copy);
    }
    let tip = rewritten
        .get(&head)
        .ok_or_else(|| invalid("The branch moved. Refresh and try again."))?;
    git.run(
        root,
        &[
            "update-ref",
            "-m",
            "GitKitten: add changes to a commit",
            &branch,
            tip,
            &head,
        ],
    )?;
    prepared.finish(git, root)?;
    Ok(String::new())
}
