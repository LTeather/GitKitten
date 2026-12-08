//! Progress and cancelling for Git commands that talk to a remote. Only their
//! download or upload can be stopped, never a merge or checkout in the working
//! folder: pulling fetches first and then merges as a separate command.

use crate::git::{io_error, AppError, Result};
use serde::Serialize;
use std::{
    cell::RefCell,
    io::Read,
    process::{Command, Output},
    sync::{Arc, Mutex},
};

/// What Git is doing, such as "Receiving objects" at 45%.
#[derive(Clone, Debug, Default, Serialize, PartialEq)]
pub struct Progress {
    pub phase: String,
    pub percent: Option<u8>,
    /// Size and speed, when Git reports them.
    pub detail: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum State {
    /// No remote command has started yet.
    Waiting,
    /// This process can be stopped.
    Running(u32),
    /// Nothing to stop: between commands, or the remote part is over.
    Settled,
    Cancelled,
}

pub struct Transfer {
    state: Mutex<State>,
    report: Box<dyn Fn(Progress) + Send + Sync>,
}

thread_local! {
    static CURRENT: RefCell<Option<Arc<Transfer>>> = const { RefCell::new(None) };
}
/// The transfer this thread's Git commands belong to, if any.
pub fn current() -> Option<Arc<Transfer>> {
    CURRENT.with(|current| current.borrow().clone())
}

/// Where `--progress` goes in a remote command's arguments; `None` for others.
pub fn progress_position(args: &[&str]) -> Option<usize> {
    match args {
        ["clone" | "fetch" | "push", ..] => Some(1),
        ["submodule", "update", ..] => Some(2),
        _ => None,
    }
}

/// From here on the current work must finish. Fails if it was cancelled before.
pub fn settle() -> Result<()> {
    if let Some(transfer) = current() {
        let mut state = transfer.state.lock().map_err(io_error)?;
        if *state == State::Cancelled {
            return Err(cancelled());
        }
        *state = State::Settled;
    }
    Ok(())
}

fn cancelled() -> AppError {
    AppError::new("cancelled", "Cancelled.")
}

impl Transfer {
    pub fn new(report: impl Fn(Progress) + Send + Sync + 'static) -> Arc<Self> {
        Arc::new(Self {
            state: Mutex::new(State::Waiting),
            report: Box::new(report),
        })
    }

    /// Run `work` so that its remote commands report here and can be cancelled.
    pub fn during<T>(self: &Arc<Self>, work: impl FnOnce() -> T) -> T {
        struct Reset;
        impl Drop for Reset {
            fn drop(&mut self) {
                CURRENT.with(|current| current.borrow_mut().take());
            }
        }
        CURRENT.with(|current| *current.borrow_mut() = Some(self.clone()));
        let _reset = Reset;
        work()
    }

    /// Stop the transfer. False when it is too late to.
    pub fn cancel(&self) -> Result<bool> {
        let mut state = self.state.lock().map_err(io_error)?;
        let stopped = match *state {
            State::Waiting => true,
            // The process is only waited for with the state locked, so its ID
            // cannot belong to another process yet.
            State::Running(pid) => stop(pid),
            State::Settled => false,
            State::Cancelled => return Ok(true),
        };
        if stopped {
            *state = State::Cancelled;
        }
        Ok(stopped)
    }

    /// Run one remote command, whose output must be piped.
    pub fn run(&self, command: &mut Command) -> Result<std::io::Result<Output>> {
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            // Its own group, so that its helpers stop with it.
            command.process_group(0);
        }
        let mut child = {
            let mut state = self.state.lock().map_err(io_error)?;
            if *state == State::Cancelled {
                return Err(cancelled());
            }
            let child = match command.spawn() {
                Ok(child) => child,
                Err(error) => return Ok(Err(error)),
            };
            *state = State::Running(child.id());
            child
        };
        let mut out = child.stdout.take().expect("piped stdout");
        let mut err = child.stderr.take().expect("piped stderr");
        let mut lines = Lines::default();
        let read = std::thread::scope(|scope| {
            let stdout = scope.spawn(move || {
                let mut bytes = Vec::new();
                out.read_to_end(&mut bytes).map(|_| bytes)
            });
            let mut buffer = [0; 4096];
            let mut last = Progress::default();
            while let Ok(count @ 1..) = err.read(&mut buffer) {
                lines.push(&buffer[..count], &mut |progress| {
                    // At most one update for each percent.
                    if (&progress.phase, progress.percent) != (&last.phase, last.percent) {
                        last = progress.clone();
                        (self.report)(progress);
                    }
                });
                if lines.settled {
                    if let Ok(mut state) = self.state.lock() {
                        if matches!(*state, State::Running(_)) {
                            *state = State::Settled;
                        }
                    }
                }
            }
            stdout.join()
        });
        let mut state = self.state.lock().map_err(io_error)?;
        let status = child.wait();
        let stopped = *state == State::Cancelled;
        if !stopped {
            *state = State::Settled;
        }
        let status = match status {
            Ok(status) => status,
            Err(error) => return Ok(Err(error)),
        };
        // Finished before it could be stopped: what it did counts.
        if stopped && !status.success() {
            return Err(cancelled());
        }
        let stdout = match read {
            Ok(Ok(stdout)) => stdout,
            Ok(Err(error)) => return Ok(Err(error)),
            Err(_) => return Ok(Err(std::io::Error::other("Git output reader failed"))),
        };
        Ok(Ok(Output {
            status,
            stdout,
            stderr: lines.finish(),
        }))
    }
}

/// Stop a process and those it started, such as `git-remote-https` or `ssh`.
#[cfg(windows)]
fn stop(pid: u32) -> bool {
    use std::os::windows::process::CommandExt;
    let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    // Helpers stop first, and Git may then exit before its own turn. taskkill calls that
    // an error, so ask again until the process is gone.
    let mut stopped_any = false;
    for _ in 0..5 {
        let Ok(output) = Command::new(format!(r"{root}\System32\taskkill.exe"))
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .creation_flags(0x08000000)
            .output()
        else {
            return false;
        };
        if output.status.success() {
            return true;
        }
        // Each process it stops is a line of output; errors go elsewhere.
        if !output.stdout.trim_ascii().is_empty() {
            stopped_any = true;
        } else if output.status.code() == Some(128) {
            // Not found: stopped above, or finished before it could be.
            return stopped_any;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    false
}
#[cfg(not(windows))]
fn stop(pid: u32) -> bool {
    Command::new("/bin/kill")
        .args(["-TERM", "--", &format!("-{pid}")])
        .output()
        .is_ok_and(|output| output.status.success())
}

/// Splits Git's messages into progress updates and text worth keeping for errors.
#[derive(Default)]
struct Lines {
    partial: Vec<u8>,
    kept: Vec<u8>,
    /// Git has started to update references, so the transfer itself is over.
    settled: bool,
}
impl Lines {
    fn push(&mut self, bytes: &[u8], report: &mut impl FnMut(Progress)) {
        for &byte in bytes {
            if byte != b'\r' && byte != b'\n' {
                self.partial.push(byte);
                continue;
            }
            let line = std::mem::take(&mut self.partial);
            let text = String::from_utf8_lossy(&line);
            if let Some(progress) = parse(&text) {
                report(progress);
            } else if !noise(&text) {
                self.settled |= text.starts_with("From ") || text.starts_with("To ");
                self.kept.extend_from_slice(&line);
                self.kept.push(b'\n');
            }
        }
    }
    fn finish(mut self) -> Vec<u8> {
        self.kept.append(&mut self.partial);
        self.kept
    }
}

const PHASES: [&str; 10] = [
    "Enumerating objects",
    "Counting objects",
    "Compressing objects",
    "Receiving objects",
    "Unpacking objects",
    "Writing objects",
    "Resolving deltas",
    "Updating files",
    "Checking out files",
    "Filtering content",
];
/// A line such as `Receiving objects:  45% (9/20), 1.2 MiB | 3.4 MiB/s`.
fn parse(line: &str) -> Option<Progress> {
    let line = line.strip_prefix("remote: ").unwrap_or(line).trim();
    let (phase, rest) = line.split_once(':')?;
    if !PHASES.contains(&phase) {
        return None;
    }
    let percent = rest
        .split_once('%')
        .and_then(|(number, _)| number.trim().parse().ok())
        .filter(|percent| *percent <= 100);
    let detail = rest
        .split_once("), ")
        .map(|(_, detail)| detail.trim_end_matches(", done."))
        .filter(|detail| !detail.is_empty() && !detail.starts_with("done"))
        .map(str::to_owned);
    Some(Progress {
        phase: phase.into(),
        percent,
        detail,
    })
}
/// Statistics Git adds when it shows progress, which say nothing about an error.
fn noise(line: &str) -> bool {
    let line = line.strip_prefix("remote: ").unwrap_or(line).trim();
    line.is_empty()
        || (line.starts_with("Total ") && line.contains("(delta"))
        || line.starts_with("Delta compression using")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Stdio;
    use std::time::{Duration, Instant};

    #[test]
    fn progress_lines_are_read_and_left_out_of_errors() {
        let mut lines = Lines::default();
        let mut seen = Vec::new();
        let mut push = |lines: &mut Lines, text: &str| {
            lines.push(text.as_bytes(), &mut |progress| {
                seen.push((progress.phase, progress.percent, progress.detail))
            })
        };
        push(
            &mut lines,
            "remote: Enumerating objects: 5, done.\nremote: Total 5 (delta 0), reused 0\n",
        );
        push(
            &mut lines,
            "Receiving objects:  45% (9/20), 1.2 MiB | 3.4 MiB/s\rReceiving obj",
        );
        assert!(!lines.settled);
        push(
            &mut lines,
            "ects: 100% (20/20), 2 MiB | 3 MiB/s, done.\nFrom https://github.com/a/b\n",
        );
        assert!(lines.settled);
        push(&mut lines, "fatal: 50% broken: no");
        let detail = |text: &str| Some(text.to_owned());
        assert_eq!(
            seen,
            [
                ("Enumerating objects".into(), None, None),
                (
                    "Receiving objects".into(),
                    Some(45),
                    detail("1.2 MiB | 3.4 MiB/s")
                ),
                (
                    "Receiving objects".into(),
                    Some(100),
                    detail("2 MiB | 3 MiB/s")
                ),
            ]
        );
        assert_eq!(
            String::from_utf8(lines.finish()).unwrap(),
            "From https://github.com/a/b\nfatal: 50% broken: no"
        );
    }

    /// Something slow that starts a process of its own, as Git does.
    fn slow() -> Command {
        let mut command = Command::new("git");
        command
            .args(["-c", "alias.wait=!sleep 30", "wait"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        command
    }

    #[test]
    fn cancelling_stops_a_running_command_and_its_children() {
        let transfer = Transfer::new(|_| {});
        let running = transfer.clone();
        let start = Instant::now();
        let thread = std::thread::spawn(move || running.run(&mut slow()));
        while !matches!(*transfer.state.lock().unwrap(), State::Running(_)) {
            assert!(start.elapsed() < Duration::from_secs(10));
            std::thread::sleep(Duration::from_millis(10));
        }
        // Let the alias start its own process too.
        std::thread::sleep(Duration::from_millis(500));
        assert!(transfer.cancel().unwrap());
        let Err(error) = thread.join().unwrap() else {
            panic!("the command was not cancelled");
        };
        assert_eq!(error.code, "cancelled");
        assert!(start.elapsed() < Duration::from_secs(20));
    }

    #[test]
    fn cancelling_early_prevents_the_command_and_late_does_nothing() {
        let early = Transfer::new(|_| {});
        assert!(early.cancel().unwrap());
        assert_eq!(early.run(&mut slow()).unwrap_err().code, "cancelled");

        let late = Transfer::new(|_| {});
        let mut version = Command::new("git");
        version
            .arg("--version")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        assert!(late.run(&mut version).unwrap().unwrap().status.success());
        assert!(!late.cancel().unwrap());
    }
}
