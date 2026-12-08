//! Changing comments, reacting to them, and resolving review threads.
use super::*;

/// What a change is about. Review summaries belong to their pull request, the
/// rest to the repository.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Subject {
    /// The description of an issue or pull request.
    Issue,
    IssueComment,
    PullComment,
    Review,
}

/// The comment writes GitKitten can send; never a general API proxy.
#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum CommentAction {
    Edit {
        subject: Subject,
        id: u64,
        /// The pull request of a review summary.
        #[serde(default)]
        pull: Option<u64>,
        body: String,
    },
    Delete {
        subject: Subject,
        id: u64,
    },
    React {
        subject: Subject,
        id: u64,
        content: String,
        remove: bool,
    },
    /// Resolve a review thread, or open it again.
    Resolve {
        thread: String,
        resolved: bool,
    },
}

/// Reactions as the REST API names them, and as GraphQL does.
const REACTIONS: [(&str, &str); 8] = [
    ("+1", "THUMBS_UP"),
    ("-1", "THUMBS_DOWN"),
    ("laugh", "LAUGH"),
    ("hooray", "HOORAY"),
    ("confused", "CONFUSED"),
    ("heart", "HEART"),
    ("rocket", "ROCKET"),
    ("eyes", "EYES"),
];

/// What the REST API leaves out of a conversation.
#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Talk {
    /// The account's own reactions.
    reactions: Vec<OwnReactions>,
    threads: Vec<ReviewThread>,
}
#[derive(Debug, PartialEq, Serialize)]
struct OwnReactions {
    subject: Subject,
    id: u64,
    contents: Vec<&'static str>,
}
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReviewThread {
    id: String,
    /// IDs of its comments, which the REST API lists without their thread.
    comments: Vec<u64>,
    resolved: bool,
    resolved_by: Option<String>,
    /// Whether the account may resolve it, or open it again.
    can_change: bool,
}

const TALK_PAGES: usize = 10;
const TALK_QUERY: &str =
    "query($owner: String!, $repo: String!, $number: Int!, $comments: String, $threads: String) {
  repository(owner: $owner, name: $repo) {
    issueOrPullRequest(number: $number) {
      ... on Issue {
        reactionGroups { content viewerHasReacted }
        comments(first: 100, after: $comments) {
          pageInfo { hasNextPage endCursor }
          nodes { url reactionGroups { content viewerHasReacted } }
        }
      }
      ... on PullRequest {
        reactionGroups { content viewerHasReacted }
        comments(first: 100, after: $comments) {
          pageInfo { hasNextPage endCursor }
          nodes { url reactionGroups { content viewerHasReacted } }
        }
        reviewThreads(first: 100, after: $threads) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id isResolved viewerCanResolve viewerCanUnresolve resolvedBy { login }
            comments(first: 100) { nodes { url reactionGroups { content viewerHasReacted } } }
          }
        }
      }
    }
  }
}";

impl GitHub {
    /// Edit, delete or react to a comment, or resolve a review thread.
    pub async fn write_comment(
        &self,
        owner: &str,
        repo: &str,
        action: CommentAction,
    ) -> Result<Value> {
        let url = |path: &str| format!("{}{path}", api_base(&host()));
        match action {
            CommentAction::Edit {
                subject,
                id,
                pull,
                body,
            } => {
                let path = comment_path(owner, repo, subject, id, pull)?;
                if body.trim().is_empty() {
                    return Err(AppError::new("invalid_request", "Write a comment first."));
                }
                if body.chars().count() > BODY_LIMIT {
                    return Err(AppError::new(
                        "invalid_request",
                        "The comment is too long for GitHub.",
                    ));
                }
                let request = if subject == Subject::Review {
                    client().put(url(&path))
                } else {
                    client().patch(url(&path))
                };
                self.send(request.json(&json!({"body":body}))).await
            }
            CommentAction::Delete { subject, id } => {
                let path = comment_path(owner, repo, subject, id, None)?;
                self.send(client().delete(url(&path))).await
            }
            CommentAction::React {
                subject,
                id,
                content,
                remove,
            } => {
                let path = reactions_path(owner, repo, subject, id, &content)?;
                // Reacting again answers with the reaction that is already there,
                // which names the one to remove.
                let reaction = self
                    .send(client().post(url(&path)).json(&json!({"content":content})))
                    .await?;
                if !remove {
                    return Ok(Value::Null);
                }
                let id = positive(reaction["id"].as_u64(), "GitHub did not find the reaction.")?;
                self.send(client().delete(url(&format!("{path}/{id}"))))
                    .await
            }
            CommentAction::Resolve { thread, resolved } => {
                let value = self
                    .send(
                        client()
                            .post(graphql_url(&host()))
                            .json(&resolve_mutation(&thread, resolved)?),
                    )
                    .await?;
                let data = graphql_result(value)?;
                let thread = review_thread(&data["change"]["thread"]).ok_or_else(|| {
                    AppError::new("github_response", "GitHub did not return the conversation.")
                })?;
                serde_json::to_value(thread).map_err(|e| AppError::new("github_response", e))
            }
        }
    }

    /// The account's reactions in an issue or pull request, and its review threads.
    pub async fn talk(&self, owner: &str, repo: &str, number: u64) -> Result<Talk> {
        repo_path(Some(owner), Some(repo))?;
        let number = positive(Some(number), "Choose an issue or pull request.")?;
        let mut talk = Talk::default();
        let (mut comments, mut threads) = (Value::Null, Value::Null);
        for page in 0..TALK_PAGES {
            let request = json!({"query":TALK_QUERY,"variables":{
                "owner":owner,"repo":repo,"number":number,"comments":comments,"threads":threads,
            }});
            let data = graphql_result(
                self.send(client().post(graphql_url(&host())).json(&request))
                    .await?,
            )?;
            let item = &data["repository"]["issueOrPullRequest"];
            collect_talk(&mut talk, item, number, page == 0);
            let more_comments = next_page(&item["comments"], &mut comments);
            let more_threads = next_page(&item["reviewThreads"], &mut threads);
            if !more_comments && !more_threads {
                break;
            }
        }
        Ok(talk)
    }
}

/// Move past the page just read. A list that has ended keeps its last place, so
/// reading on for the other one adds nothing to it.
fn next_page(list: &Value, cursor: &mut Value) -> bool {
    if list["pageInfo"]["endCursor"].is_string() {
        *cursor = list["pageInfo"]["endCursor"].clone();
    }
    list["pageInfo"]["hasNextPage"].as_bool() == Some(true)
}

fn own_reactions(value: &Value) -> Vec<&'static str> {
    value["reactionGroups"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|group| group["viewerHasReacted"].as_bool() == Some(true))
        .filter_map(|group| {
            let name = group["content"].as_str()?;
            Some(REACTIONS.iter().find(|(_, graphql)| *graphql == name)?.0)
        })
        .collect()
}
/// A comment's REST ID, which ends its address. GraphQL's own number for it
/// does not hold today's large IDs.
fn comment_id(comment: &Value) -> Option<u64> {
    let (_, name) = comment["url"].as_str()?.rsplit_once('#')?;
    name.strip_prefix("issuecomment-")
        .or_else(|| name.strip_prefix("discussion_r"))?
        .parse()
        .ok()
}
fn review_thread(value: &Value) -> Option<ReviewThread> {
    let resolved = value["isResolved"].as_bool()?;
    let permission = if resolved {
        "viewerCanUnresolve"
    } else {
        "viewerCanResolve"
    };
    Some(ReviewThread {
        id: value["id"].as_str()?.to_owned(),
        comments: value["comments"]["nodes"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(comment_id)
            .collect(),
        resolved,
        resolved_by: value["resolvedBy"]["login"].as_str().map(str::to_owned),
        can_change: value[permission].as_bool() == Some(true),
    })
}
fn collect_talk(talk: &mut Talk, item: &Value, number: u64, first: bool) {
    let nodes = |value: &Value| value["nodes"].as_array().cloned().unwrap_or_default();
    let mut add = |subject, id: Option<u64>, value: &Value| {
        let contents = own_reactions(value);
        if let (Some(id), false) = (id, contents.is_empty()) {
            talk.reactions.push(OwnReactions {
                subject,
                id,
                contents,
            });
        }
    };
    if first {
        add(Subject::Issue, Some(number), item);
    }
    for comment in nodes(&item["comments"]) {
        add(Subject::IssueComment, comment_id(&comment), &comment);
    }
    let threads = nodes(&item["reviewThreads"]);
    for comment in threads.iter().flat_map(|thread| nodes(&thread["comments"])) {
        add(Subject::PullComment, comment_id(&comment), &comment);
    }
    talk.threads
        .extend(threads.iter().filter_map(review_thread));
}

fn comment_path(
    owner: &str,
    repo: &str,
    subject: Subject,
    id: u64,
    pull: Option<u64>,
) -> Result<String> {
    let base = repo_path(Some(owner), Some(repo))?;
    let id = positive(Some(id), "Choose a comment.")?;
    Ok(match subject {
        Subject::IssueComment => format!("{base}/issues/comments/{id}"),
        Subject::PullComment => format!("{base}/pulls/comments/{id}"),
        // Without a pull request, as when deleting, reviews are refused.
        Subject::Review => format!("{base}/pulls/{}/reviews/{id}", pull_number(pull)?),
        Subject::Issue => return Err(AppError::new("invalid_request", "Choose a comment.")),
    })
}
fn reactions_path(
    owner: &str,
    repo: &str,
    subject: Subject,
    id: u64,
    content: &str,
) -> Result<String> {
    if !REACTIONS.iter().any(|(name, _)| *name == content) {
        return Err(AppError::new("invalid_request", "Choose a reaction."));
    }
    let path = match subject {
        Subject::Issue => format!(
            "{}/issues/{}",
            repo_path(Some(owner), Some(repo))?,
            positive(Some(id), "Choose an issue.")?
        ),
        // The REST API has no reactions to review summaries.
        Subject::Review => {
            return Err(AppError::new(
                "invalid_request",
                "Reviews take reactions only on GitHub.",
            ))
        }
        _ => comment_path(owner, repo, subject, id, None)?,
    };
    Ok(format!("{path}/reactions"))
}
fn resolve_mutation(thread: &str, resolved: bool) -> Result<Value> {
    if thread.is_empty()
        || thread.len() > 200
        || !thread
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-=+/".contains(&b))
    {
        return Err(AppError::new("invalid_request", "Choose a conversation."));
    }
    let query = if resolved {
        "mutation($id: ID!) { change: resolveReviewThread(input: {threadId: $id}) { thread { id isResolved viewerCanResolve viewerCanUnresolve resolvedBy { login } } } }"
    } else {
        "mutation($id: ID!) { change: unresolveReviewThread(input: {threadId: $id}) { thread { id isResolved viewerCanResolve viewerCanUnresolve resolvedBy { login } } } }"
    };
    Ok(json!({"query":query,"variables":{"id":thread}}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comment_writes_stay_in_the_repository() {
        let path = |subject, id, pull| comment_path("cat", "kitten", subject, id, pull);
        assert_eq!(
            path(Subject::IssueComment, 3_000_000_000, None).unwrap(),
            "/repos/cat/kitten/issues/comments/3000000000"
        );
        assert_eq!(
            path(Subject::PullComment, 5, None).unwrap(),
            "/repos/cat/kitten/pulls/comments/5"
        );
        assert_eq!(
            path(Subject::Review, 5, Some(7)).unwrap(),
            "/repos/cat/kitten/pulls/7/reviews/5"
        );
        assert!(path(Subject::Review, 5, None).is_err());
        assert!(path(Subject::Issue, 5, None).is_err());
        assert!(path(Subject::PullComment, 0, None).is_err());
        assert!(comment_path("cat", "..", Subject::PullComment, 5, None).is_err());
    }

    #[test]
    fn only_githubs_reactions_are_sent() {
        let path = |subject, content| reactions_path("cat", "kitten", subject, 7, content);
        assert_eq!(
            path(Subject::Issue, "+1").unwrap(),
            "/repos/cat/kitten/issues/7/reactions"
        );
        assert_eq!(
            path(Subject::PullComment, "eyes").unwrap(),
            "/repos/cat/kitten/pulls/comments/7/reactions"
        );
        assert!(path(Subject::Issue, "poop").is_err());
        assert!(path(Subject::Review, "+1").is_err());
    }

    #[test]
    fn threads_are_resolved_by_a_fixed_mutation() {
        let resolve = resolve_mutation("PRRT_kw=", true).unwrap();
        assert!(resolve["query"]
            .as_str()
            .unwrap()
            .contains(": resolveReviewThread("));
        assert_eq!(resolve["variables"], json!({"id":"PRRT_kw="}));
        assert!(resolve_mutation("PRRT_kw=", false).unwrap()["query"]
            .as_str()
            .unwrap()
            .contains(": unresolveReviewThread("));
        assert!(resolve_mutation("", true).is_err());
        assert!(resolve_mutation("a\"b", true).is_err());
    }

    #[test]
    fn conversations_name_own_reactions_and_threads() {
        let group = |content: &str, mine: bool| json!({"content":content,"viewerHasReacted":mine});
        let page = json!({
            "reactionGroups": [group("ROCKET", true), group("HEART", false)],
            "comments": {"nodes": [
                {"url":"https://github.com/cat/kitten/pull/7#issuecomment-3000000000",
                 "reactionGroups":[group("THUMBS_UP", true), group("NEW_ONE", true)]},
                {"url":"https://github.com/cat/kitten/pull/7#issuecomment-2","reactionGroups":[]},
            ]},
            "reviewThreads": {"nodes": [{
                "id":"PRRT_1","isResolved":true,"viewerCanResolve":false,"viewerCanUnresolve":true,
                "resolvedBy":{"login":"tabby"},
                "comments":{"nodes":[
                    {"url":"https://github.com/cat/kitten/pull/7#discussion_r8",
                     "reactionGroups":[group("EYES", true)]},
                    {"url":"https://github.com/cat/kitten/pull/7#discussion_r9","reactionGroups":null},
                ]},
            }]},
        });
        let mut talk = Talk::default();
        collect_talk(&mut talk, &page, 7, true);
        assert_eq!(
            serde_json::to_value(&talk).unwrap(),
            json!({
                "reactions": [
                    {"subject":"issue","id":7,"contents":["rocket"]},
                    {"subject":"issue_comment","id":3_000_000_000_u64,"contents":["+1"]},
                    {"subject":"pull_comment","id":8,"contents":["eyes"]},
                ],
                "threads": [{"id":"PRRT_1","comments":[8,9],"resolved":true,
                    "resolvedBy":"tabby","canChange":true}],
            })
        );
        // Issues have no threads, and later pages do not repeat the description.
        let mut later = Talk::default();
        let again = json!({"reactionGroups":[group("EYES", true)]});
        collect_talk(&mut later, &again, 7, false);
        assert_eq!(later, Talk::default());
    }

    #[test]
    fn finished_lists_keep_their_place() {
        let mut cursor = Value::Null;
        let page =
            |more: bool, end: Value| json!({"pageInfo":{"hasNextPage":more,"endCursor":end}});
        assert!(next_page(&page(true, json!("a")), &mut cursor));
        assert!(!next_page(&page(false, json!("b")), &mut cursor));
        assert!(!next_page(&page(false, Value::Null), &mut cursor));
        assert!(!next_page(&Value::Null, &mut cursor));
        assert_eq!(cursor, json!("b"));
    }
}
