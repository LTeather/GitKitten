//! A repository's open security alerts from Dependabot and code scanning. Only
//! reads: dismissing or fixing an alert happens on GitHub or in the code.
use super::*;

/// One page of each kind is read: the most urgent alerts come first anyway, and a
/// repository with more is told to look on GitHub for the rest.
const ALERT_PAGE: usize = 100;
/// Longer advisory summaries and rule descriptions are cut to this many characters.
const TEXT_LIMIT: usize = 300;

/// An open alert, the same shape for both kinds.
#[derive(Debug, Serialize, PartialEq)]
pub struct SecurityAlert {
    /// `dependabot` or `code_scanning`.
    source: &'static str,
    number: u64,
    /// `critical`, `high`, `medium` or `low`.
    severity: &'static str,
    /// The advisory's summary or the rule's description.
    summary: String,
    /// The vulnerable package or the rule's ID.
    subject: String,
    /// The package's ecosystem, or the tool that found the problem.
    origin: Option<String>,
    /// The manifest or source file it was found in.
    path: Option<String>,
    line: Option<u64>,
    /// The first version that fixes a vulnerable package.
    fixed_in: Option<String>,
    url: String,
    created: String,
    updated: String,
}

/// What one kind of alert says for the repository.
#[derive(Debug, Serialize, PartialEq)]
pub struct SecuritySource {
    alerts: Vec<SecurityAlert>,
    /// Why GitHub would not list them: turned off, not set up or no access.
    unavailable: Option<String>,
    /// Whether every open alert is listed.
    complete: bool,
}
#[derive(Debug, Serialize, PartialEq)]
pub struct Security {
    dependabot: SecuritySource,
    code_scanning: SecuritySource,
}

impl GitHub {
    /// Open Dependabot and code scanning alerts, most severe first. Either kind
    /// may be turned off or hidden from the account; that is reported, not failed.
    pub async fn security(&self, owner: &str, repo: &str) -> Result<Security> {
        let (dependabot, code) = security_paths(owner, repo)?;
        Ok(Security {
            dependabot: self.alerts_from(&dependabot, dependabot_alert).await?,
            code_scanning: self.alerts_from(&code, code_alert).await?,
        })
    }

    async fn alerts_from(
        &self,
        path: &str,
        parse: fn(&Value) -> Option<SecurityAlert>,
    ) -> Result<SecuritySource> {
        let response = self
            .send_raw(client().get(format!("{}{path}", api_base(&host()))))
            .await?;
        let status = response.status().as_u16();
        let limited = response
            .headers()
            .get("x-ratelimit-remaining")
            .is_some_and(|value| value.as_bytes() == b"0");
        // GitHub answers 403 when alerts are turned off or need Advanced Security,
        // and 404 when code scanning never ran or the account may not see alerts.
        if matches!(status, 403 | 404) && !limited {
            let body: Value = response.json().await.unwrap_or(Value::Null);
            return Ok(SecuritySource {
                alerts: vec![],
                unavailable: Some(unavailable_reason(status, &body)),
                complete: true,
            });
        }
        let value = read_response(response).await?;
        Ok(alert_list(&value, parse))
    }
}

fn security_paths(owner: &str, repo: &str) -> Result<(String, String)> {
    let path = repo_path(Some(owner), Some(repo))?;
    Ok((
        format!("{path}/dependabot/alerts?state=open&sort=updated&direction=desc&per_page={ALERT_PAGE}"),
        format!("{path}/code-scanning/alerts?state=open&sort=updated&direction=desc&per_page={ALERT_PAGE}"),
    ))
}

fn unavailable_reason(status: u16, body: &Value) -> String {
    let message = body["message"].as_str().unwrap_or_default().trim();
    if message.is_empty() || message.eq_ignore_ascii_case("not found") {
        return if status == 404 {
            "Not set up, or this account cannot see these alerts.".to_owned()
        } else {
            "This account cannot see these alerts.".to_owned()
        };
    }
    short(message)
}

fn alert_list(value: &Value, parse: fn(&Value) -> Option<SecurityAlert>) -> SecuritySource {
    let items = value.as_array().map(Vec::as_slice).unwrap_or_default();
    let mut alerts: Vec<_> = items.iter().filter_map(parse).collect();
    alerts.sort_by_key(|alert| rank(alert.severity));
    SecuritySource {
        alerts,
        unavailable: None,
        complete: items.len() < ALERT_PAGE,
    }
}

fn rank(severity: &str) -> u8 {
    match severity {
        "critical" => 0,
        "high" => 1,
        "medium" => 2,
        _ => 3,
    }
}

/// GitHub's severities in four levels. Code scanning rules without a security
/// severity are graded by how serious the tool considers them.
fn severity(value: &str) -> &'static str {
    match value.to_ascii_lowercase().as_str() {
        "critical" => "critical",
        "high" | "error" => "high",
        "medium" | "moderate" | "warning" => "medium",
        _ => "low",
    }
}

fn short(text: &str) -> String {
    let text = text.trim();
    match text.char_indices().nth(TEXT_LIMIT) {
        Some((end, _)) => format!("{}…", &text[..end]),
        None => text.to_owned(),
    }
}

fn text(value: &Value) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(short)
}

fn dependabot_alert(item: &Value) -> Option<SecurityAlert> {
    let advisory = &item["security_advisory"];
    let package = &item["dependency"]["package"];
    Some(SecurityAlert {
        source: "dependabot",
        number: item["number"].as_u64()?,
        severity: severity(
            item["security_vulnerability"]["severity"]
                .as_str()
                .or(advisory["severity"].as_str())
                .unwrap_or_default(),
        ),
        summary: text(&advisory["summary"]).or_else(|| text(&advisory["ghsa_id"]))?,
        subject: text(&package["name"])?,
        origin: text(&package["ecosystem"]),
        path: text(&item["dependency"]["manifest_path"]),
        line: None,
        fixed_in: text(&item["security_vulnerability"]["first_patched_version"]["identifier"]),
        url: item["html_url"].as_str()?.to_owned(),
        created: item["created_at"].as_str().unwrap_or_default().to_owned(),
        updated: item["updated_at"].as_str().unwrap_or_default().to_owned(),
    })
}

fn code_alert(item: &Value) -> Option<SecurityAlert> {
    let rule = &item["rule"];
    let location = &item["most_recent_instance"]["location"];
    Some(SecurityAlert {
        source: "code_scanning",
        number: item["number"].as_u64()?,
        severity: severity(
            rule["security_severity_level"]
                .as_str()
                .or(rule["severity"].as_str())
                .unwrap_or_default(),
        ),
        summary: text(&rule["description"])
            .or_else(|| text(&item["most_recent_instance"]["message"]["text"]))
            .or_else(|| text(&rule["name"]))?,
        subject: text(&rule["id"]).or_else(|| text(&rule["name"]))?,
        origin: text(&item["tool"]["name"]),
        path: text(&location["path"]),
        line: location["start_line"].as_u64(),
        fixed_in: None,
        url: item["html_url"].as_str()?.to_owned(),
        created: item["created_at"].as_str().unwrap_or_default().to_owned(),
        updated: item["updated_at"].as_str().unwrap_or_default().to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alert_reads_stay_in_the_repository() {
        let (dependabot, code) = security_paths("cat", "kitten").unwrap();
        assert!(dependabot.starts_with("/repos/cat/kitten/dependabot/alerts?state=open&"));
        assert!(code.starts_with("/repos/cat/kitten/code-scanning/alerts?state=open&"));
        assert!(dependabot.ends_with("per_page=100"));
        assert!(security_paths("cat", "../kitten").is_err());
        assert!(security_paths("", "kitten").is_err());
    }

    #[test]
    fn dependabot_alerts_name_the_package_and_its_fix() {
        let found = alert_list(
            &json!([
                {"number":3,"html_url":"https://github.com/cat/kitten/security/dependabot/3",
                 "created_at":"2026-12-01T10:00:00Z","updated_at":"2026-12-02T10:00:00Z",
                 "dependency":{"package":{"ecosystem":"npm","name":"left-pad"},"manifest_path":"package-lock.json"},
                 "security_advisory":{"summary":"Prototype pollution","severity":"medium","ghsa_id":"GHSA-1"},
                 "security_vulnerability":{"severity":"high","first_patched_version":{"identifier":"1.3.1"}}},
                {"number":4,"html_url":"https://github.com/cat/kitten/security/dependabot/4",
                 "dependency":{"package":{"name":"tar"}},
                 "security_advisory":{"ghsa_id":"GHSA-2","severity":"critical"},
                 "security_vulnerability":{"first_patched_version":null}},
                {"number":5,"dependency":{"package":{"name":"broken"}}}
            ]),
            dependabot_alert,
        );
        assert!(found.complete);
        assert_eq!(found.alerts.len(), 2);
        // Most severe first, with the vulnerability's own severity winning.
        assert_eq!(found.alerts[0].number, 4);
        assert_eq!(found.alerts[0].severity, "critical");
        assert_eq!(found.alerts[0].summary, "GHSA-2");
        assert_eq!(found.alerts[0].fixed_in, None);
        let left_pad = &found.alerts[1];
        assert_eq!(left_pad.severity, "high");
        assert_eq!(left_pad.subject, "left-pad");
        assert_eq!(left_pad.origin.as_deref(), Some("npm"));
        assert_eq!(left_pad.path.as_deref(), Some("package-lock.json"));
        assert_eq!(left_pad.fixed_in.as_deref(), Some("1.3.1"));
    }

    #[test]
    fn code_scanning_alerts_point_at_the_line() {
        let found = alert_list(
            &json!([
                {"number":9,"html_url":"https://github.com/cat/kitten/security/code-scanning/9",
                 "rule":{"id":"js/xss","severity":"warning","security_severity_level":"high","description":"Cross-site scripting"},
                 "tool":{"name":"CodeQL"},
                 "most_recent_instance":{"location":{"path":"src/page.ts","start_line":12}}},
                {"number":10,"html_url":"https://github.com/cat/kitten/security/code-scanning/10",
                 "rule":{"id":"js/unused","severity":"note","description":"Unused variable"},
                 "most_recent_instance":{"location":{"path":"src/a.ts"}}},
                {"number":11,"html_url":"https://github.com/cat/kitten/security/code-scanning/11",
                 "rule":{"id":"py/sql","severity":"error"},
                 "most_recent_instance":{"message":{"text":"Query built from user input"}}}
            ]),
            code_alert,
        );
        let numbers: Vec<_> = found.alerts.iter().map(|alert| alert.number).collect();
        assert_eq!(numbers, [9, 11, 10]);
        assert_eq!(found.alerts[0].severity, "high");
        assert_eq!(found.alerts[0].line, Some(12));
        assert_eq!(found.alerts[0].origin.as_deref(), Some("CodeQL"));
        assert_eq!(found.alerts[1].summary, "Query built from user input");
        assert_eq!(found.alerts[2].severity, "low");
    }

    #[test]
    fn a_full_page_is_not_the_whole_list() {
        let page: Vec<_> = (1..=ALERT_PAGE as u64)
            .map(|number| json!({"number":number,"html_url":"https://github.com/a/b/x","rule":{"id":"r","description":"d"}}))
            .collect();
        assert!(!alert_list(&Value::Array(page), code_alert).complete);
    }

    #[test]
    fn turned_off_alerts_say_why_briefly() {
        assert_eq!(
            unavailable_reason(
                403,
                &json!({"message":"Dependabot alerts are disabled for this repository."})
            ),
            "Dependabot alerts are disabled for this repository."
        );
        assert!(unavailable_reason(404, &json!({"message":"Not Found"})).starts_with("Not set up"));
        assert!(unavailable_reason(403, &Value::Null).contains("cannot see"));
        let long = "x".repeat(400);
        assert_eq!(
            unavailable_reason(403, &json!({ "message": long }))
                .chars()
                .count(),
            TEXT_LIMIT + 1
        );
    }
}
