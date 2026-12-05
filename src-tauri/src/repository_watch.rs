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
            // Directory timestamp changes accompany file events and are also caused by reads.
            if matches!(
                event.kind,
                EventKind::Modify(ModifyKind::Any | ModifyKind::Metadata(_))
            ) && path.is_dir()
            {
                return false;
            }
            !git_dirs.iter().any(|git_dir| {
                path.strip_prefix(git_dir).is_ok_and(|relative| {
                    relative.starts_with("objects")
                        || relative.extension().is_some_and(|ext| ext == "lock")
                })
            })
        })
        .collect()
}

fn has_repository_changes(
    git: &GitService,
    root: &Path,
    git_dirs: &[PathBuf],
    paths: HashSet<PathBuf>,
) -> bool {
    // Git metadata is not subject to worktree ignore rules. Index, HEAD and refs still refresh.
    if paths
        .iter()
        .any(|path| git_dirs.iter().any(|dir| path.starts_with(dir)))
    {
        return true;
    }
    let relative: Vec<_> = paths
        .iter()
        .filter_map(|path| path.strip_prefix(root).ok())
        .map(|path| path.to_string_lossy().replace('\\', "/"))
        .collect();
    for chunk in relative.chunks(32) {
        let input: Vec<_> = chunk
            .iter()
            .flat_map(|path| path.bytes().chain(std::iter::once(0)))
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
        if chunk.iter().any(|path| !ignored.contains(path)) {
            return true;
        }
    }
    false
}

pub fn watch(
    git: Arc<GitService>,
    root: PathBuf,
    git_dirs: Vec<PathBuf>,
    changed: impl Fn() + Send + 'static,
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
            while let Ok(first) = receiver.recv() {
                let deadline = Instant::now() + Duration::from_millis(150);
                let mut paths = HashSet::new();
                let mut rescan = false;
                let mut collect = |event: notify::Result<Event>| {
                    if let Ok(event) = event {
                        rescan |= event.need_rescan() || event.paths.is_empty();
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
                if rescan || has_repository_changes(&git, &root, &git_dirs, paths) {
                    changed();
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
            move || {
                let _ = sender.send(());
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
        receiver
            .recv_timeout(Duration::from_secs(3))
            .expect("a real edit must still refresh");
    }
    #[test]
    fn ignored_outputs_do_not_refresh_but_tracked_and_real_changes_do() {
        let (repo, git) = fixture();
        let root = repo.path();
        let dirs = vec![root.join(".git")];
        let changes = |names: &[&str]| names.iter().map(|name| root.join(name)).collect();
        assert!(!has_repository_changes(
            &git,
            root,
            &dirs,
            changes(&["build/out.exe", "debug.log"])
        ));
        assert!(has_repository_changes(
            &git,
            root,
            &dirs,
            changes(&["build/out.exe", "source.rs"])
        ));
        assert!(has_repository_changes(
            &git,
            root,
            &dirs,
            changes(&[".git/index"])
        ));
        assert!(has_repository_changes(
            &git,
            root,
            &dirs,
            changes(&[".git/HEAD"])
        ));
        assert!(has_repository_changes(
            &git,
            root,
            &dirs,
            changes(&[".git/refs/heads/main"])
        ));
        std::fs::write(root.join("tracked.log"), "tracked despite ignore").unwrap();
        git.run(root, &["add", "-f", "tracked.log"]).unwrap();
        assert!(has_repository_changes(
            &git,
            root,
            &dirs,
            changes(&["tracked.log"])
        ));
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
