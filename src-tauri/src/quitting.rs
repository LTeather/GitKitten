//! Closing the window while Git is changing a repository asks first, since a
//! commit, rebase or push made of several steps could stop halfway.
use std::{sync::Mutex, time::Duration};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Default)]
pub struct Work {
    running: Vec<(u64, String)>,
    next: u64,
    /// Quit once nothing is running.
    quit: bool,
}
pub type Running = Mutex<Work>;

impl Work {
    fn begin(&mut self, action: &str) -> u64 {
        self.next += 1;
        self.running.push((self.next, action.to_owned()));
        self.next
    }
    fn end(&mut self, id: u64) {
        self.running.retain(|(other, _)| *other != id);
    }
    fn idle(&self) -> bool {
        self.running.is_empty()
    }
    fn should_quit(&self) -> bool {
        self.quit && self.idle()
    }
}

/// One running operation, until this is dropped.
pub struct Guard {
    app: AppHandle,
    id: u64,
}
pub fn begin(app: &AppHandle, action: &str) -> Guard {
    let id = app
        .state::<Running>()
        .lock()
        .map_or(0, |mut work| work.begin(action));
    Guard {
        app: app.clone(),
        id,
    }
}
impl Drop for Guard {
    fn drop(&mut self) {
        let Ok((idle, quit)) = self.app.state::<Running>().lock().map(|mut work| {
            work.end(self.id);
            (work.idle(), work.should_quit())
        }) else {
            return;
        };
        if idle {
            let _ = self.app.emit("work-finished", ());
        }
        if quit {
            quit_soon(self.app.clone());
        }
    }
}
/// Some tasks are several operations in a row, so give the next one time to start.
fn quit_soon(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(700));
        let quit = app
            .state::<Running>()
            .lock()
            .is_ok_and(|work| work.should_quit());
        if quit {
            app.exit(0);
        }
    });
}

/// Whether the app may close now. If not, the window asks what to do.
pub fn allowed(app: &AppHandle) -> bool {
    let actions: Vec<String> = match app.state::<Running>().lock() {
        Ok(work) if !work.idle() => work.running.iter().map(|item| item.1.clone()).collect(),
        _ => return true,
    };
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    // Without anyone to ask, closing must still work.
    app.emit("quit-blocked", actions).is_err()
}

/// The answer: quit `now`, when `finished`, or `stay` open.
#[tauri::command]
pub fn quit(app: AppHandle, when: String) -> crate::git::Result<()> {
    let ready = {
        let running = app.state::<Running>();
        let mut work = running.lock().map_err(crate::git::io_error)?;
        work.quit = when == "finished";
        work.should_quit()
    };
    if when == "now" {
        app.exit(0);
    } else if ready {
        quit_soon(app);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn quits_only_once_everything_has_finished() {
        let mut work = Work::default();
        assert!(work.idle() && !work.should_quit());
        let push = work.begin("push");
        let commit = work.begin("commit_selected");
        work.quit = true;
        work.end(push);
        assert!(!work.should_quit());
        work.end(commit);
        assert!(work.should_quit());
        // Another step of the same task started meanwhile.
        work.begin("branch_delete");
        assert!(!work.should_quit());
    }
}
