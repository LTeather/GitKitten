//! A short-lived authenticated loopback bridge lets Git ASKPASS reach the UI.
//! Secrets only travel over loopback and are never persisted or logged.
use crate::git::{AppError, Result};
use serde::Serialize;
use std::io::Read;
use std::{
    collections::HashMap,
    sync::{Arc, Condvar, Mutex},
    time::Duration,
};
use tauri::Emitter;

type Answer = Arc<(Mutex<Option<Option<String>>>, Condvar)>;
#[derive(Default)]
pub struct CredentialPrompts {
    pending: Mutex<HashMap<String, Answer>>,
}
#[derive(Clone, Serialize)]
pub struct Prompt {
    id: String,
    prompt: String,
}

impl CredentialPrompts {
    pub fn answer(&self, id: &str, value: Option<String>) -> Result<()> {
        if let Some(answer) = self
            .pending
            .lock()
            .map_err(crate::git::io_error)?
            .remove(id)
        {
            *answer.0.lock().map_err(crate::git::io_error)? = Some(value);
            answer.1.notify_one();
        }
        Ok(())
    }
}

pub fn start(app: tauri::AppHandle, prompts: Arc<CredentialPrompts>) -> Result<(String, String)> {
    let server = tiny_http::Server::http("127.0.0.1:0").map_err(crate::git::io_error)?;
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(crate::git::io_error)?;
    let secret: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    let endpoint = format!("http://{}/askpass", server.server_addr());
    let expected_secret = secret.clone();
    std::thread::spawn(move || {
        let mut counter = 0u64;
        for mut request in server.incoming_requests() {
            let authorized = request.headers().iter().any(|h| {
                h.field.equiv("X-GitKitten-Secret") && h.value.as_str() == expected_secret
            });
            if !authorized
                || request.url() != "/askpass"
                || request.method() != &tiny_http::Method::Post
            {
                let _ = request.respond(tiny_http::Response::empty(403));
                continue;
            }
            let mut prompt = String::new();
            if std::io::Read::take(request.as_reader(), 4096)
                .read_to_string(&mut prompt)
                .is_err()
            {
                let _ = request.respond(tiny_http::Response::empty(400));
                continue;
            }
            counter += 1;
            let id = counter.to_string();
            let answer: Answer = Arc::new((Mutex::new(None), Condvar::new()));
            if let Ok(mut pending) = prompts.pending.lock() {
                pending.insert(id.clone(), answer.clone());
            }
            let _ = app.emit(
                "credential-request",
                Prompt {
                    id: id.clone(),
                    prompt,
                },
            );
            let guard = answer.0.lock().expect("credential mutex");
            let (mut guard, _) = answer
                .1
                .wait_timeout_while(guard, Duration::from_secs(180), |answer| answer.is_none())
                .expect("credential condition");
            let response = match guard.take().flatten() {
                Some(value) => tiny_http::Response::from_string(value),
                None => tiny_http::Response::from_string("Cancelled").with_status_code(401),
            };
            if let Ok(mut pending) = prompts.pending.lock() {
                pending.remove(&id);
            }
            let _ = request.respond(response);
        }
    });
    Ok((endpoint, secret))
}

pub fn run_helper() -> Result<()> {
    let endpoint = std::env::var("GITKITTEN_ASKPASS_URL").map_err(crate::git::io_error)?;
    let secret = std::env::var("GITKITTEN_ASKPASS_SECRET").map_err(crate::git::io_error)?;
    if !endpoint.starts_with("http://127.0.0.1:") {
        return Err(AppError::new("askpass", "Invalid endpoint"));
    }
    let response = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(185))
        .build()
        .map_err(crate::git::io_error)?
        .post(endpoint)
        .header("X-GitKitten-Secret", secret)
        .body(
            std::env::args()
                .nth(2)
                .unwrap_or_else(|| "Git credential".into()),
        )
        .send()
        .map_err(crate::git::io_error)?
        .error_for_status()
        .map_err(crate::git::io_error)?;
    println!("{}", response.text().map_err(crate::git::io_error)?);
    Ok(())
}
