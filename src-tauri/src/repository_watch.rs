use crate::git::{io_error, GitService, Result};
use notify::{
    event::{MetadataKind, ModifyKind},
    Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher,
};
use std::{
    collections::HashSet,
    path::{Path, PathBuf},
    sync::{mpsc, Arc},
    time::{Duration, Instant},
};

fn relevant_paths(event: Event, git_dirs: &[PathBuf]) -> Vec<PathBuf> {
    if matches!(
        event.kind,
        EventKind::Access(_) | EventKind::Modify(ModifyKind::Metadata(MetadataKind::AccessTime))
    ) {
        return Vec::new();
    }
    event
        .paths
        .into_iter()
        .filter(|path| {
            let transient = git_dirs.iter().any(|git_dir| {
                path.strip_prefix(git_dir).is_ok_and(|relative| {
                    relative.starts_with("objects")
                        || relative.extension().is_some_and(|ext| ext == "lock")
                })
            });
            // Directory timestamp changes accompany file events and are also caused by reads.
            // Asking the disk comes last: a build sends thousands of these.
            !transient
                && !(matches!(
                    event.kind,
                    EventKind::Modify(ModifyKind::Any | ModifyKind::Metadata(_))
                ) && path.is_dir())
        })
        .collect()
}

/// What a batch of file events means for the repository.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Change {
    /// Only working files, so history and references are as they were.
    Files,
    /// Git's own files too, or it is not known what changed.
    Repository,
}

/// Ignored folders found so far, such as `node_modules` or `target`. A build writes to
/// them all the time, and this answers for those files without starting Git.
struct IgnoredFolders {
    folders: HashSet<PathBuf>,
    since: Instant,
}
impl IgnoredFolders {
    /// Rules outside the repository (`core.excludesFile`) can change without an event.
    const LIFETIME: Duration = Duration::from_secs(60);

    fn new() -> Self {
        Self {
            folders: HashSet::new(),
            since: Instant::now(),
        }
    }
    fn forget(&mut self) {
        *self = Self::new();
    }
    fn contains(&self, path: &Path) -> bool {
        !self.folders.is_empty()
            && path
                .ancestors()
                .skip(1)
                .any(|folder| self.folders.contains(folder))
    }
}

/// Paths given to one `git check-ignore`. Starting Git costs far more than a path does.
const CHECK_PATHS: usize = 1000;

fn repository_change(
    git: &GitService,
    root: &Path,
    git_dirs: &[PathBuf],
    ignored_folders: &mut IgnoredFolders,
    mut paths: HashSet<PathBuf>,
) -> Option<Change> {
    // Git metadata is not subject to worktree ignore rules. Index, HEAD and refs still refresh.
    if paths
        .iter()
        .any(|path| git_dirs.iter().any(|dir| path.starts_with(dir)))
    {
        // The index decides too: a tracked file is never ignored.
        ignored_folders.forget();
        return Some(Change::Repository);
    }
    if ignored_folders.since.elapsed() > IgnoredFolders::LIFETIME {
        ignored_folders.forget();
    }
    // Rules inside an ignored folder, as many packages have, change nothing.
    paths.retain(|path| !ignored_folders.contains(path));
    if paths
        .iter()
        .any(|path| path.file_name().is_some_and(|name| name == ".gitignore"))
    {
        ignored_folders.forget();
    }
    let relative: Vec<_> = paths
        .iter()
        .filter_map(|path| path.strip_prefix(root).ok())
        .collect();
    let name = |path: &Path| path.to_string_lossy().replace('\\', "/");
    for chunk in relative.chunks(CHECK_PATHS) {
        // Their folders too, to remember the ignored ones. Git does not call a folder
        // ignored while a file in it is tracked.
        let folders: HashSet<&Path> = chunk
            .iter()
            .flat_map(|path| path.ancestors().skip(1))
            .filter(|folder| !folder.as_os_str().is_empty())
            .collect();
        let input: Vec<_> = chunk
            .iter()
            .chain(&folders)
            .flat_map(|path| name(path).into_bytes().into_iter().chain([0]))
            .collect();
        // Exit 1 means nothing is ignored. On other errors refresh conservatively too.
        let ignored = git
            .run_with_input(root, &["check-ignore", "-z", "--stdin"], &input)
            .unwrap_or_default();
        let ignored: HashSet<_> = ignored
            .split(|byte| *byte == 0)
            .filter(|path| !path.is_empty())
            .map(|path| String::from_utf8_lossy(path).replace('\\', "/"))
            .collect();
        ignored_folders.folders.extend(
            folders
                .iter()
                .filter(|folder| ignored.contains(&name(folder)))
                .map(|folder| root.join(folder)),
        );
        if chunk.iter().any(|path| !ignored.contains(&name(path))) {
            return Some(Change::Files);
        }
    }
    None
}

pub fn watch(
    git: Arc<GitService>,
    root: PathBuf,
    git_dirs: Vec<PathBuf>,
    changed: impl Fn(Change) + Send + 'static,
) -> Result<RecommendedWatcher> {
    let (sender, receiver) = mpsc::channel();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<Event>| {
        let _ = sender.send(event);
    })
    .map_err(io_error)?;
    watcher
        .watch(&root, RecursiveMode::Recursive)
        .map_err(io_error)?;
    for dir in &git_dirs {
        if !dir.starts_with(&root) {
            watcher
                .watch(dir, RecursiveMode::Recursive)
                .map_err(io_error)?;
        }
    }
    std::thread::Builder::new()
        .name("repository-watch".into())
        .spawn(move || {
            let mut ignored_folders = IgnoredFolders::new();
            while let Ok(first) = receiver.recv() {
                let deadline = Instant::now() + Duration::from_millis(150);
                let mut paths = HashSet::new();
                let mut rescan = false;
                let mut collect = |event: notify::Result<Event>| {
                    if let Ok(event) = event {
                        rescan |= event.need_rescan() || event.paths.is_empty();
                        // Writing one file sends several events.
                        if event
                            .paths
                            .iter()
                            .all(|path| paths.contains(path) || ignored_folders.contains(path))
                        {
                            return;
                        }
                        paths.extend(relevant_paths(event, &git_dirs));
                    }
                };
                collect(first);
                while Instant::now() < deadline {
                    match receiver.recv_timeout(deadline.saturating_duration_since(Instant::now()))
                    {
                        Ok(event) => collect(event),
                        Err(_) => break,
                    }
                }
                let change = if rescan {
                    ignored_folders.forget();
                    Some(Change::Repository)
                } else {
                    repository_change(&git, &root, &git_dirs, &mut ignored_folders, paths)
                };
                if let Some(change) = change {
                    changed(change);
                }
            }
        })
        .map_err(io_error)?;
    Ok(watcher)
}

#[cfg(test)]
mod tests {
    use super::*;
    use notify::event::{AccessKind, CreateKind, DataChange, RemoveKind};
    fn fixture() -> (tempfile::TempDir, GitService) {
        let repo = tempfile::tempdir().unwrap();
        let git = GitService::new("git".into());
        git.run(repo.path(), &["init", "-b", "main"]).unwrap();
        std::fs::write(repo.path().join(".gitignore"), "build/\n*.log\n").unwrap();
        (repo, git)
    }
    #[test]
    fn native_watcher_ignores_build_output_and_refresh_reads_but_reports_edits() {
        let (repo, git) = fixture();
        let root = std::fs::canonicalize(repo.path()).unwrap();
        std::fs::create_dir(root.join("build")).unwrap();
        std::fs::write(root.join("source.rs"), "before").unwrap();
        git.run(&root, &["add", "source.rs"]).unwrap();
        let git = Arc::new(git);
        let (sender, receiver) = mpsc::channel();
        let _watcher = watch(
            git.clone(),
            root.clone(),
            vec![root.join(".git")],
            move |change| {
                let _ = sender.send(change);
            },
        )
        .unwrap();
        for _ in 0..10 {
            std::fs::write(root.join("build/out.exe"), "ignored output").unwrap();
        }
        git.snapshot(root.to_str().unwrap()).unwrap();
        assert!(
            receiver.recv_timeout(Duration::from_millis(800)).is_err(),
            "ignored output or reading status caused a refresh"
        );
        std::fs::write(root.join("source.rs"), "after").unwrap();
        let change = receiver
            .recv_timeout(Duration::from_secs(3))
            .expect("a real edit must still refresh");
        assert_eq!(change, Change::Files);
        git.run(&root, &["add", "source.rs"]).unwrap();
        let change = receiver
            .recv_timeout(Duration::from_secs(3))
            .expect("staging must still refresh");
        assert_eq!(change, Change::Repository);
    }
    #[test]
    fn ignored_outputs_do_not_refresh_but_tracked_and_real_changes_do() {
        let (repo, git) = fixture();
        let root = repo.path();
        let dirs = vec![root.join(".git")];
        let change = |names: &[&str]| {
            let paths = names.iter().map(|name| root.join(name)).collect();
            repository_change(&git, root, &dirs, &mut IgnoredFolders::new(), paths)
        };
        assert_eq!(change(&["build/out.exe", "debug.log"]), None);
        assert_eq!(change(&["build/out.exe", "source.rs"]), Some(Change::Files));
        for file in [".git/index", ".git/HEAD", ".git/refs/heads/main"] {
            assert_eq!(change(&["source.rs", file]), Some(Change::Repository));
        }
        std::fs::write(root.join("tracked.log"), "tracked despite ignore").unwrap();
        git.run(root, &["add", "-f", "tracked.log"]).unwrap();
        assert_eq!(change(&["tracked.log"]), Some(Change::Files));
    }
    #[test]
    fn ignored_folders_are_remembered_until_the_rules_or_the_index_change() {
        let (repo, git) = fixture();
        let root = repo.path();
        let dirs = vec![root.join(".git")];
        std::fs::create_dir_all(root.join("build/deep")).unwrap();
        std::fs::write(root.join("build/deep/out.txt"), "output").unwrap();
        let mut folders = IgnoredFolders::new();
        let mut change = |names: &[&str]| {
            let paths = names.iter().map(|name| root.join(name)).collect();
            let change = repository_change(&git, root, &dirs, &mut folders, paths);
            (change, folders.contains(&root.join("build/other.txt")))
        };
        assert_eq!(change(&["build/deep/out.txt"]), (None, true));
        // A package's own rules do not matter inside an ignored folder.
        assert_eq!(change(&["build/.gitignore"]), (None, true));
        // Once a file in it is tracked, the folder is no longer ignored as a whole.
        git.run(root, &["add", "-f", "build/deep/out.txt"]).unwrap();
        assert_eq!(change(&[".git/index"]), (Some(Change::Repository), false));
        assert_eq!(
            change(&["build/deep/out.txt"]),
            (Some(Change::Files), false)
        );
        assert_eq!(change(&["build/new.txt"]), (None, false));
        git.run(root, &["rm", "--cached", "-q", "build/deep/out.txt"])
            .unwrap();
        assert_eq!(change(&["build/new.txt"]), (None, true));
        std::fs::write(root.join(".gitignore"), "*.log\n").unwrap();
        assert_eq!(change(&[".gitignore"]), (Some(Change::Files), false));
        assert_eq!(change(&["build/new.txt"]), (Some(Change::Files), false));
    }
    #[test]
    fn reads_and_git_transients_do_not_refresh_and_real_edits_still_do() {
        let (repo, _) = fixture();
        let root = repo.path();
        let dirs = vec![root.join(".git")];
        let event = |kind, path| Event::new(kind).add_path(root.join(path));
        assert!(relevant_paths(
            event(EventKind::Access(AccessKind::Read), "file.txt"),
            &dirs
        )
        .is_empty());
        assert!(relevant_paths(
            event(
                EventKind::Modify(ModifyKind::Metadata(MetadataKind::AccessTime)),
                "file.txt"
            ),
            &dirs
        )
        .is_empty());
        assert!(relevant_paths(
            event(EventKind::Modify(ModifyKind::Any), ".git/index.lock"),
            &dirs
        )
        .is_empty());
        assert!(relevant_paths(
            event(EventKind::Create(CreateKind::File), ".git/objects/ab/hash"),
            &dirs
        )
        .is_empty());
        assert!(!relevant_paths(
            event(
                EventKind::Modify(ModifyKind::Data(DataChange::Content)),
                "objects/source.rs"
            ),
            &dirs
        )
        .is_empty());
        assert!(!relevant_paths(
            event(EventKind::Remove(RemoveKind::File), "deleted.rs"),
            &dirs
        )
        .is_empty());
        assert!(!relevant_paths(
            event(
                EventKind::Modify(ModifyKind::Metadata(MetadataKind::Permissions)),
                "script.sh"
            ),
            &dirs
        )
        .is_empty());
        let external_git = root.join("external.git");
        assert!(relevant_paths(
            event(
                EventKind::Modify(ModifyKind::Any),
                "external.git/index.lock"
            ),
            std::slice::from_ref(&external_git)
        )
        .is_empty());
        assert!(!relevant_paths(
            event(EventKind::Modify(ModifyKind::Any), "external.git/index"),
            &[external_git]
        )
        .is_empty());
    }
}
