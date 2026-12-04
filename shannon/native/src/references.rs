
use std::collections::{BTreeMap, BTreeSet};

use crate::model::{Reference, ReferenceKind, ReferenceOrigin};

const MAX_REFERENCES: usize = 60;

const MAX_CANDIDATES: usize = 4000;

const BROWSE: &str = "atlassian.net/browse/";
const WIKI: &str = "atlassian.net/wiki/";
const GITHUB: &str = "github.com/";
/// The argument every Atlassian MCP tool names an issue with.
const ISSUE_ARG: &str = "\"issueIdOrKey\":\"";
const CLOUD_ARG: &str = "\"cloudId\":\"";

const WRITE_TOOLS: [&str; 7] = [
    "createJiraIssue",
    "createConfluencePage",
    "updateConfluencePage",
    "editJiraIssue",
    "addCommentToJiraIssue",
    "transitionJiraIssue",
    "createIssueLink",
];

/// Accumulates one session's references as its lines go past.
#[derive(Default)]
pub struct Collector {
    /// Keyed by url so the same thing seen twice is one entry. The value keeps
    /// the strongest origin seen for it.
    found: BTreeMap<String, Reference>,
    /// Project prefixes this session proved real — see `confirm`.
    confirmed: BTreeSet<String>,
    /// Bare keys awaiting a verdict on their prefix.
    candidates: Vec<(String, ReferenceOrigin)>,
    /// The Atlassian site this session talks to, learned rather than configured.
    site: Option<String>,
    pending_writes: BTreeSet<String>,
    /// Issue titles harvested from whatever wrote the whole record down.
    summaries: BTreeMap<String, String>,
    /// The timestamp of the line being scanned, for ordering.
    now: Option<i64>,
}

impl Collector {
    pub fn line(&mut self, raw: &str, is_user_line: bool, at: Option<i64>) {
        self.now = at;
        let has_atlassian = raw.contains("atlassian");
        let has_github = raw.contains(GITHUB);

        let typed = is_user_line && !raw.contains("\"tool_result\"") && !raw.contains("mcpMeta");

        if !has_atlassian && !has_github && !typed {
            return;
        }

        let is_write_call = raw.contains("mcp__atlassian__")
            && WRITE_TOOLS.iter().any(|tool| raw.contains(tool));
        if is_write_call {
            self.remember_write(raw);
            self.confirm_project(raw);
        }

        // A result whose call was a write. Answering yes here is what carries
        // the origin across the line boundary between the two.
        let is_write_result = self.is_pending_result(raw);

        let origin = if is_write_call || is_write_result {
            ReferenceOrigin::Written
        } else if typed {
            ReferenceOrigin::Typed
        } else {
            ReferenceOrigin::Seen
        };

        if has_atlassian {
            self.cloud_ids(raw);
            if raw.contains("summary") {
                self.harvest_summaries(raw);
            }
            self.browse_urls(raw, origin);
            self.wiki_urls(raw, origin);
            self.issue_args(raw, origin);
        }
        if has_github {
            self.github_urls(raw, origin);
        }
        if typed || is_write_result {
            self.bare_keys(raw, origin);
        }
    }

    /// Note the `tool_use` ids on a write call, so its result can be recognised.
    fn remember_write(&mut self, raw: &str) {
        const ID: &str = "\"id\":\"toolu";
        if self.pending_writes.len() >= 512 {
            return;
        }
        for start in matches(raw, ID) {
            let after = &raw[start + "\"id\":\"".len()..];
            let Some(end) = after.find('"') else { continue };
            self.pending_writes.insert(after[..end].to_string());
        }
    }

    /// `"projectKey":"UPM"` — a real project, said outright.
    fn confirm_project(&mut self, raw: &str) {
        const ARG: &str = "\"projectKey\":\"";
        for start in matches(raw, ARG) {
            let after = &raw[start + ARG.len()..];
            let Some(end) = after.find('"') else { continue };
            let value = &after[..end];
            if !value.is_empty() && value.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
            {
                self.confirmed.insert(value.to_string());
            }
        }
    }

    /// Whether this line carries the result of a remembered write call.
    fn is_pending_result(&self, raw: &str) -> bool {
        const REF: &str = "\"tool_use_id\":\"";
        if self.pending_writes.is_empty() {
            return false;
        }
        for start in matches(raw, REF) {
            let after = &raw[start + REF.len()..];
            let Some(end) = after.find('"') else { continue };
            if self.pending_writes.contains(&after[..end]) {
                return true;
            }
        }
        false
    }

    /// `"cloudId":"citrix.atlassian.net"` — where this session's Jira lives.
    fn cloud_ids(&mut self, raw: &str) {
        if self.site.is_some() {
            return;
        }
        for start in matches(raw, CLOUD_ARG) {
            let after = &raw[start + CLOUD_ARG.len()..];
            let Some(end) = after.find('"') else { continue };
            let value = &after[..end];
            // The argument also takes a bare UUID, which is a site id and not a
            // host — it cannot be put in a link, so only a hostname counts.
            if value.ends_with("atlassian.net") {
                self.site = Some(value.to_string());
                return;
            }
        }
    }

    /// `https://<site>/browse/UPM-123` — a key *and* proof of its project.
    fn browse_urls(&mut self, raw: &str, origin: ReferenceOrigin) {
        for start in matches(raw, BROWSE) {
            let after = &raw[start + BROWSE.len()..];
            let Some(key) = leading_key(after) else { continue };

            if self.site.is_none() {
                self.site = site_before(raw, start);
            }
            self.confirm(&key);
            let url = self.browse_url(&key);
            self.add(ReferenceKind::Jira, key, url, origin);
        }
    }

    /// A Confluence page URL, kept whole — its id is in the path and its title
    /// is not, so the URL is the only honest label until one is opened.
    fn wiki_urls(&mut self, raw: &str, origin: ReferenceOrigin) {
        for start in matches(raw, WIKI) {
            let Some(site) = site_before(raw, start) else { continue };
            let path = leading_url_path(&raw[start + WIKI.len()..]);
            if path.is_empty() {
                continue;
            }
            let url = format!("https://{site}/wiki/{path}");
            let label = page_label(&path);
            self.add(ReferenceKind::Confluence, label, url, origin);
        }
    }

    /// `"issueIdOrKey":"UPM-123"` in a tool's arguments. Structured, so it
    /// proves the project prefix even when no URL was ever written out.
    fn issue_args(&mut self, raw: &str, origin: ReferenceOrigin) {
        for start in matches(raw, ISSUE_ARG) {
            let after = &raw[start + ISSUE_ARG.len()..];
            let Some(key) = leading_key(after) else { continue };
            self.confirm(&key);
            let url = self.browse_url(&key);
            self.add(ReferenceKind::Jira, key, url, origin);
        }
    }

    /// `github.com/owner/repo/pull/123` and its `issues` twin.
    fn github_urls(&mut self, raw: &str, origin: ReferenceOrigin) {
        for start in matches(raw, GITHUB) {
            let rest = &raw[start + GITHUB.len()..];
            let path = leading_url_path(rest);
            let parts: Vec<&str> = path.split('/').collect();
            if parts.len() < 4 {
                continue;
            }
            let (owner, repo, section, number) = (parts[0], parts[1], parts[2], parts[3]);
            if section != "pull" && section != "issues" {
                continue;
            }
            if number.is_empty() || !number.bytes().all(|b| b.is_ascii_digit()) {
                continue;
            }
            let url = format!("https://github.com/{owner}/{repo}/{section}/{number}");
            self.add(
                ReferenceKind::Github,
                format!("{owner}/{repo}#{number}"),
                url,
                origin,
            );
        }
    }

    fn bare_keys(&mut self, raw: &str, origin: ReferenceOrigin) {
        if self.candidates.len() >= MAX_CANDIDATES {
            return;
        }
        for key in scan_keys(raw) {
            self.candidates.push((key, origin));
            if self.candidates.len() >= MAX_CANDIDATES {
                return;
            }
        }
    }

    fn browse_url(&self, key: &str) -> String {
        match &self.site {
            Some(site) => format!("https://{site}/browse/{key}"),
            None => String::new()
        }
    }

    /// Record that this key's project is real, from a structured mention.
    fn confirm(&mut self, key: &str) {
        if let Some((prefix, _)) = key.split_once('-') {
            self.confirmed.insert(prefix.to_string());
        }
    }

    fn add(
        &mut self,
        kind: ReferenceKind,
        label: String,
        url: String,
        origin: ReferenceOrigin,
    ) {
        let seen_at = self.now;
        let key = if url.is_empty() {
            format!("{kind:?}:{label}")
        } else {
            url.clone()
        };

        self.found
            .entry(key)
            .and_modify(|existing| {
                // The strongest origin wins: a ticket that was searched for and
                // then edited is one this session acted on.
                if rank(origin) < rank(existing.origin) {
                    existing.origin = origin;
                }
                // The *newest* mention is what each group is ordered by, so a
                // key touched again late in a session rises to the top.
                if seen_at > existing.at {
                    existing.at = seen_at;
                }
            })
            .or_insert(Reference {
                kind,
                label,
                url,
                origin,
                summary: None,
                at: seen_at,
            });
    }

    fn harvest_summaries(&mut self, raw: &str) {
        for (key_pat, summary_pat) in [
            ("\"key\":\"", "\"summary\":\""),
            ("\\\"key\\\":", "\\\"summary\\\":"),
        ] {
            for start in matches(raw, key_pat) {
                let after = &raw[start + key_pat.len()..];
                let after = after.trim_start_matches([' ', '\\', '"']);
                let Some(key) = leading_key(after) else { continue };
                if self.summaries.contains_key(&key) {
                    continue;
                }

                // Within a window: the two sit in the same record, and looking
                // further would pair a key with the next issue's title.
                let window_end = (start + 600).min(raw.len());
                let window = &raw[start..raw.floor_char_boundary(window_end)];
                let Some(at) = window.find(summary_pat) else { continue };
                let value = window[at + summary_pat.len()..].trim_start_matches([' ', '\\', '"']);
                let end = value
                    .find(['"', '\\'])
                    .unwrap_or(value.len().min(160));
                let text = value[..end].trim();
                if text.len() >= 4 {
                    self.summaries.insert(key, text.to_string());
                }
            }
        }
    }

    /// Everything worth showing, strongest first.
    pub fn finish(mut self) -> Vec<Reference> {
        let candidates = std::mem::take(&mut self.candidates);

        for (key, origin) in candidates {
            let Some((prefix, _)) = key.split_once('-') else {
                continue;
            };
            if !self.confirmed.contains(prefix) {
                continue;
            }
            let url = self.browse_url(&key);
            self.add(ReferenceKind::Jira, key, url, origin);
        }

        let mut all: Vec<Reference> = self.found.into_values().collect();

        for reference in &mut all {
            if reference.kind == ReferenceKind::Jira {
                reference.summary = self.summaries.get(&reference.label).cloned();
            }
        }

        /*
         * Group by origin, then newest first inside each group.
         *
         * The label was the tiebreaker before, which sorted `UPM-10196` above
         * `UPM-13774` — alphabetical order on a number, and no relation to what
         * the session was actually doing. Time answers the question the reader
         * has: what was I last working on.
         *
         * `label` stays as the final tiebreaker so the order is stable across
         * scans; the watcher re-runs this every few seconds while a session is
         * live, and a list that reshuffles under the pointer is worse than one
         * that is slightly wrong.
         */
        all.sort_by(|left, right| {
            rank(left.origin)
                .cmp(&rank(right.origin))
                .then_with(|| right.at.cmp(&left.at))
                .then_with(|| left.label.cmp(&right.label))
        });
        all.truncate(MAX_REFERENCES);
        all
    }
}

fn rank(origin: ReferenceOrigin) -> u8 {
    match origin {
        ReferenceOrigin::Typed => 0,
        ReferenceOrigin::Written => 1,
        ReferenceOrigin::Seen => 2,
    }
}

/// Byte offsets of every occurrence of `needle`.
fn matches(haystack: &str, needle: &str) -> Vec<usize> {
    haystack.match_indices(needle).map(|(at, _)| at).collect()
}

/// `citrix.atlassian.net`, read backwards from where the path began.
fn site_before(raw: &str, path_start: usize) -> Option<String> {
    let head = &raw[..path_start];
    let scheme = head.rfind("//")?;
    let subdomain = &head[scheme + 2..];

    if !subdomain.is_empty() && !subdomain.ends_with('.') {
        return None;
    }
    if !subdomain
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
    {
        return None;
    }

    Some(format!("{subdomain}atlassian.net"))
}

/// An issue key at the very start of `text`, if there is one.
fn leading_key(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut letters = 0;
    while letters < bytes.len() && (bytes[letters].is_ascii_uppercase() || bytes[letters].is_ascii_digit()) {
        letters += 1;
    }
    if letters == 0 || !bytes[0].is_ascii_uppercase() || letters >= bytes.len() {
        return None;
    }
    if bytes[letters] != b'-' {
        return None;
    }
    let mut digits = letters + 1;
    while digits < bytes.len() && bytes[digits].is_ascii_digit() {
        digits += 1;
    }
    if digits == letters + 1 {
        return None;
    }
    Some(text[..digits].to_string())
}

/// The URL path up to whatever ends it in JSON or prose.
fn leading_url_path(text: &str) -> String {
    let end = text
        .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\\' | ')' | ']' | '>' | '\''))
        .unwrap_or(text.len());
    text[..end].trim_end_matches(['.', ',', ';']).to_string()
}

fn page_label(path: &str) -> String {
    let last = path.rsplit('/').find(|part| !part.is_empty()).unwrap_or(path);
    let readable = last.replace('+', " ");
    if readable.is_empty() {
        path.to_string()
    } else {
        readable
    }
}

/// Every `ABC-123` in a string, ignoring anything attached to a word.
fn scan_keys(text: &str) -> Vec<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut at = 0;

    while at < bytes.len() {
        if !bytes[at].is_ascii_uppercase() {
            at += 1;
            continue;
        }
        // A key cannot begin mid-word: `MYUPM-1` is not `UPM-1`.
        if at > 0 && (bytes[at - 1].is_ascii_alphanumeric() || bytes[at - 1] == b'_') {
            at += 1;
            while at < bytes.len() && bytes[at].is_ascii_alphanumeric() {
                at += 1;
            }
            continue;
        }
        match leading_key(&text[at..]) {
            Some(key) => {
                at += key.len();
                // And it cannot run into one: `UPM-1X` is not a key.
                if at < bytes.len() && (bytes[at].is_ascii_alphanumeric() || bytes[at] == b'-') {
                    continue;
                }
                out.push(key);
            }
            None => at += 1,
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Feed lines in order and take what the session would report.
    fn collect(lines: &[(&str, bool)]) -> Vec<Reference> {
        let mut collector = Collector::default();
        // A rising timestamp per line, so the newest-first ordering has
        // something real to sort on.
        for (index, (raw, is_user)) in lines.iter().enumerate() {
            collector.line(raw, *is_user, Some(1_700_000_000_000 + index as i64 * 1000));
        }
        collector.finish()
    }

    #[test]
    fn a_key_needs_its_project_proved() {
        let refs = collect(&[(r#"{"type":"user","message":{"content":"UTF-8 and SHA-256"}}"#, true)]);
        assert!(refs.is_empty());

        // The same line, once the session has said UPM is a project.
        let refs = collect(&[
            (r#"{"type":"assistant","message":{"content":[{"type":"tool_use","name":"mcp__atlassian__getJiraIssue","input":{"issueIdOrKey":"UPM-1"}}]}}"#, false),
            (r#"{"type":"user","message":{"content":"also UPM-99 and UTF-8"}}"#, true),
        ]);
        let labels: Vec<&str> = refs.iter().map(|r| r.label.as_str()).collect();
        assert!(labels.contains(&"UPM-99"), "got {labels:?}");
        assert!(!labels.iter().any(|l| l.starts_with("UTF")), "got {labels:?}");
    }

    #[test]
    fn a_created_ticket_is_found_through_its_result() {
        /*
         * The case that made `pending_writes` exist. `createJiraIssue` answers
         * on its own line with `{"key":"UPM-13267"}` — no tool name, because
         * the call was the line before, and no `issueIdOrKey`. Without the id
         * link the one reference the reader cares most about was the one thing
         * missed.
         */
        let refs = collect(&[
            (
                r#"{"type":"assistant","message":{"content":[{"type":"tool_use","id":"toolu_01","name":"mcp__atlassian__createJiraIssue","input":{"cloudId":"citrix.atlassian.net","projectKey":"UPM"}}]}}"#,
                false,
            ),
            (
                r#"{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"toolu_01","content":"{\"key\": \"UPM-13267\", \"self\": \"https://api.atlassian.com/x\"}"}]}}"#,
                true,
            ),
        ]);

        assert_eq!(refs.len(), 1, "got {refs:?}");
        assert_eq!(refs[0].label, "UPM-13267");
        assert_eq!(refs[0].origin, ReferenceOrigin::Written);
        assert_eq!(refs[0].url, "https://citrix.atlassian.net/browse/UPM-13267");
    }

    #[test]
    fn a_search_result_never_outranks_what_was_typed() {
        // The 574-against-10 case, in miniature: both are collected, and the
        // order is what keeps the typed one findable.
        let refs = collect(&[
            (r#"{"type":"user","message":{"content":"look at https://citrix.atlassian.net/browse/UPM-1"}}"#, true),
            (r#"{"type":"user","mcpMeta":{"x":1},"message":{"content":"UPM-500 UPM-501"}}"#, false),
        ]);

        assert_eq!(refs[0].label, "UPM-1");
        assert_eq!(refs[0].origin, ReferenceOrigin::Typed);
        assert!(refs.iter().skip(1).all(|r| r.origin == ReferenceOrigin::Seen));
    }

    #[test]
    fn an_unknown_site_produces_no_link_rather_than_a_broken_one() {
        // `https://jira/browse/UPM-1` was the first version's answer here: a
        // link that looks real and goes nowhere.
        let refs = collect(&[
            (r#"{"type":"assistant","message":{"content":[{"type":"tool_use","name":"mcp__atlassian__getJiraIssue","input":{"issueIdOrKey":"UPM-1"}}]}}"#, false),
        ]);
        assert_eq!(refs.len(), 1);
        assert_eq!(refs[0].url, "");
    }

    #[test]
    fn a_browse_url_teaches_the_session_its_site() {
        let refs = collect(&[(
            r#"{"type":"user","message":{"content":"see https://citrix.atlassian.net/browse/WEM-52452"}}"#,
            true,
        )]);
        assert_eq!(refs.len(), 1, "got {refs:?}");
        assert_eq!(refs[0].url, "https://citrix.atlassian.net/browse/WEM-52452");
    }

    #[test]
    fn a_confluence_page_is_found_and_named() {
        // 88 of these in the corpus and the extractor reported zero, for the
        // same reason as above —  gave up before it read the path.
        let refs = collect(&[(
            r#"{"type":"user","message":{"content":"https://citrix.atlassian.net/wiki/spaces/WinAppDelivery/pages/1877705048/Concept+spec+for+UPM-12427"}}"#,
            true,
        )]);
        let page = refs.iter().find(|r| r.kind == ReferenceKind::Confluence).expect("a page");
        assert_eq!(page.label, "Concept spec for UPM-12427");
        assert!(page.url.ends_with("/Concept+spec+for+UPM-12427"), "got {}", page.url);
    }

    #[test]
    fn github_takes_pulls_and_issues_and_nothing_else() {
        let refs = collect(&[(
            r#"{"type":"user","message":{"content":"https://github.com/o/r/pull/3021 https://github.com/o/r/blob/main/x.rs"}}"#,
            true,
        )]);

        assert_eq!(refs.len(), 1, "got {refs:?}");
        assert_eq!(refs[0].label, "o/r#3021");
        assert_eq!(refs[0].kind, ReferenceKind::Github);
    }

    #[test]
    fn a_key_inside_a_word_is_not_a_key() {
        let refs = collect(&[
            (r#"{"type":"assistant","message":{"content":[{"type":"tool_use","name":"mcp__atlassian__getJiraIssue","input":{"issueIdOrKey":"UPM-1"}}]}}"#, false),
            (r#"{"type":"user","message":{"content":"MYUPM-7 and UPM-7X and UPM-7"}}"#, true),
        ]);
        let labels: Vec<&str> = refs.iter().map(|r| r.label.as_str()).collect();
        assert!(labels.contains(&"UPM-7"), "got {labels:?}");
        assert_eq!(labels.iter().filter(|l| l.starts_with("UPM-7")).count(), 1);
    }
}
