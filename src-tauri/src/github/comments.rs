//! Changing comments, reacting to them, and resolving review threads.
use super::*;
use std::collections::BTreeMap;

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
        /// The pull request of a review summary.
        #[serde(default)]
        pull: Option<u64>,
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
    /// How many people reacted; only for reviews, which the REST API does not count.
    #[serde(skip_serializing_if = "Option::is_none")]
    counts: Option<BTreeMap<&'static str, u64>>,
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
    "query($owner: String!, $repo: String!, $number: Int!, $comments: String, $threads: String, $reviews: String) {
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
        reviews(first: 100, after: $reviews) {
          pageInfo { hasNextPage endCursor }
          nodes { url reactionGroups { content viewerHasReacted reactors { totalCount } } }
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
                pull,
                content,
                remove,
            } => {
                if subject == Subject::Review {
                    // Only GraphQL takes these, and it knows the review by another ID.
                    let path = comment_path(owner, repo, subject, id, pull)?;
                    let name = graphql_reaction(&content)?;
                    let review = self.send(client().get(url(&path))).await?;
                    let node = review["node_id"].as_str().ok_or_else(|| {
                        AppError::new("github_response", "GitHub did not return the review.")
                    })?;
                    let request = review_reaction(node, name, remove);
                    let sent = client().post(graphql_url(&host())).json(&request);
                    graphql_result(self.send(sent).await?)?;
                    return Ok(Value::Null);
                }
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
        let (mut comments, mut threads, mut reviews) = (Value::Null, Value::Null, Value::Null);
        for page in 0..TALK_PAGES {
            let request = json!({"query":TALK_QUERY,"variables":{
                "owner":owner,"repo":repo,"number":number,"comments":comments,"threads":threads,"reviews":reviews,
            }});
            let data = graphql_result(
                self.send(client().post(graphql_url(&host())).json(&request))
                    .await?,
            )?;
            let item = &data["repository"]["issueOrPullRequest"];
            collect_talk(&mut talk, item, number, page == 0);
            let more_comments = next_page(&item["comments"], &mut comments);
            let more_threads = next_page(&item["reviewThreads"], &mut threads);
            let more_reviews = next_page(&item["reviews"], &mut reviews);
            if !more_comments && !more_threads && !more_reviews {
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
fn reaction_counts(value: &Value) -> BTreeMap<&'static str, u64> {
    value["reactionGroups"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|group| {
            let name = group["content"].as_str()?;
            let count = group["reactors"]["totalCount"]
                .as_u64()
                .filter(|n| *n > 0)?;
            Some((
                REACTIONS.iter().find(|(_, graphql)| *graphql == name)?.0,
                count,
            ))
        })
        .collect()
}
/// A comment's REST ID, which ends its address. GraphQL's own number for it
/// does not hold today's large IDs.
fn comment_id(comment: &Value) -> Option<u64> {
    let (_, name) = comment["url"].as_str()?.rsplit_once('#')?;
    name.strip_prefix("issuecomment-")
        .or_else(|| name.strip_prefix("discussion_r"))
        .or_else(|| name.strip_prefix("pullrequestreview-"))?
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
        let counts = (subject == Subject::Review)
            .then(|| reaction_counts(value))
            .filter(|counts| !counts.is_empty());
        if let (Some(id), true) = (id, !contents.is_empty() || counts.is_some()) {
            talk.reactions.push(OwnReactions {
                subject,
                id,
                contents,
                counts,
            });
        }
    };
    if first {
        add(Subject::Issue, Some(number), item);
    }
    for comment in nodes(&item["comments"]) {
        add(Subject::IssueComment, comment_id(&comment), &comment);
    }
    for review in nodes(&item["reviews"]) {
        add(Subject::Review, comment_id(&review), &review);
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
fn graphql_reaction(content: &str) -> Result<&'static str> {
    REACTIONS
        .iter()
        .find(|(name, _)| *name == content)
        .map(|(_, graphql)| *graphql)
        .ok_or_else(|| AppError::new("invalid_request", "Choose a reaction."))
}
fn review_reaction(node: &str, content: &str, remove: bool) -> Value {
    let query = if remove {
        "mutation($id: ID!, $content: ReactionContent!) { removeReaction(input: {subjectId: $id, content: $content}) { clientMutationId } }"
    } else {
        "mutation($id: ID!, $content: ReactionContent!) { addReaction(input: {subjectId: $id, content: $content}) { clientMutationId } }"
    };
    json!({"query":query,"variables":{"id":node,"content":content}})
}
fn reactions_path(
    owner: &str,
    repo: &str,
    subject: Subject,
    id: u64,
    content: &str,
) -> Result<String> {
    graphql_reaction(content)?;
    let path = match subject {
        Subject::Issue => format!(
            "{}/issues/{}",
            repo_path(Some(owner), Some(repo))?,
            positive(Some(id), "Choose an issue.")?
        ),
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
        // Reviews have no REST reactions, so they use one of two fixed mutations.
        assert!(path(Subject::Review, "+1").is_err());
        let add = review_reaction("PRR_1", graphql_reaction("+1").unwrap(), false);
        assert!(add["query"].as_str().unwrap().contains("{ addReaction("));
        assert_eq!(
            add["variables"],
            json!({"id":"PRR_1","content":"THUMBS_UP"})
        );
        let remove = review_reaction("PRR_1", "THUMBS_UP", true);
        assert!(remove["query"]
            .as_str()
            .unwrap()
            .contains("{ removeReaction("));
        assert!(graphql_reaction("poop").is_err());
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
            "reviews": {"nodes": [
                {"url":"https://github.com/cat/kitten/pull/7#pullrequestreview-4","reactionGroups":[
                    {"content":"HEART","viewerHasReacted":false,"reactors":{"totalCount":2}},
                    {"content":"EYES","viewerHasReacted":false,"reactors":{"totalCount":0}}]},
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
                    {"subject":"review","id":4,"contents":[],"counts":{"heart":2}},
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
