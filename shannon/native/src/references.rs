//! Jira issues, Confluence pages and GitHub links a session touched.
//!
//! Folded into the read loop `parse_session` was already running, so it adds no
//! I/O at all. The alternative was a second full pass on demand, measured in
//! Node at 194 ms for a 16 MB transcript and 307 ms for a 30 MB one — paid
//! every time a panel opened, where this is paid once by a scan that was
//! happening anyway.
//!
//! **Scanned as raw JSON text rather than through the parsed line.** A
//! reference can be in a prompt, in a tool's arguments, in a tool's result or
//! in an MCP payload, and reaching all four through typed fields would mean
//! deserialising content this scanner otherwise never looks at. The patterns
//! are specific enough that the surrounding JSON punctuation cannot produce
//! one.
//!
//! Hand-written rather than `regex`, which is not in this crate's dependencies.
//! Three patterns this shape are a short byte scan, and adding a crate to avoid
//! sixty lines would also be a crate to fetch at build time.

use std::collections::{BTreeMap, BTreeSet};

use crate::model::{Reference, ReferenceKind, ReferenceOrigin};

/// How many references one session may report.
///
/// Held in memory for every session in every project, and the tail past this is
/// not a list anyone reads: the worst session in the corpus mentions 574
/// distinct Jira keys, essentially all of them one search's output.
const MAX_REFERENCES: usize = 60;

/// Bare keys held back until the session proves the prefix is a real project.
///
/// Unbounded collection here would be the same flood the cap above exists for,
/// so this is capped separately and generously.
const MAX_CANDIDATES: usize = 4000;

const BROWSE: &str = "atlassian.net/browse/";
const WIKI: &str = "atlassian.net/wiki/";
const GITHUB: &str = "github.com/";
/// The argument every Atlassian MCP tool names an issue with.
const ISSUE_ARG: &str = "\"issueIdOrKey\":\"";
/// The argument every Atlassian MCP tool names the *site* with.
///
/// The second way to learn where to link, and the one that carries most
/// sessions: a conversation that only ever reached Jira through MCP has
/// `"cloudId":"citrix.atlassian.net"` on every call and no `/browse/` URL
/// anywhere. Without this the site was unknown for exactly those sessions.
const CLOUD_ARG: &str = "\"cloudId\":\"";

/// Tool names that *make or change* the thing they name.
///
/// The distinction that decides whether a reference is worth showing. A read or
/// a search mentions whatever matched; these act on one specific artifact, so
/// their results rank with what the user typed. `createJiraIssue` alone appears
/// 57 times in the corpus — a ticket Claude was asked to file can only ever
/// arrive in a tool *result*, because the key does not exist until then.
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
    /// `tool_use` ids of write calls whose results have not gone past yet.
    ///
    /// **A created ticket's key exists only in the result, and the result is
    /// its own line.** `createJiraIssue` answers with
    /// `{"id":"2793807","key":"UPM-13267","self":"https://api.atlassian.com/…"}`
    /// — no `issueIdOrKey`, and no tool name, because the call was the line
    /// before. Without this the one reference the user most wanted (the ticket
    /// they asked Claude to file) was the one thing missed.
    pending_writes: BTreeSet<String>,
    /// Issue titles harvested from whatever wrote the whole record down.
    summaries: BTreeMap<String, String>,
    /// The timestamp of the line being scanned, for ordering.
    now: Option<i64>,
}

impl Collector {
    /// Take one raw transcript line.
    ///
    /// `is_user_line` is the line's own `type == "user"` and not a sidechain;
    /// the rest of the origin is decided here, because whether a `user` line is
    /// a person or a tool result is visible in the text and not in the type.
    pub fn line(&mut self, raw: &str, is_user_line: bool, at: Option<i64>) {
        self.now = at;
        /*
         * Two gates, both measured.
         *
         * The whole index scan is 1,486 ms without this scanner. A first
         * version ran the bare-key search on every line — gated on
         * `contains('-')`, which is no gate at all, since every uuid in every
         * line has one — and took it to **4,440 ms**, three times over, on a
         * scan the file watcher repeats every few seconds while a session is
         * live. These two checks are what brought it back.
         */
        let has_atlassian = raw.contains("atlassian");
        let has_github = raw.contains(GITHUB);

        /*
         * A person typed this, so it is worth reading in full.
         *
         * The only place bare `UPM-123` prose is scanned for, and the reason
         * the cost went away: typed lines are a tiny fraction of a transcript,
         * where assistant text and tool results are nearly all of it. What is
         * lost is a key mentioned only in an answer and never anywhere
         * structured — and if Claude did anything with it, the structured
         * mention below catches it regardless.
         */
        let typed = is_user_line && !raw.contains("\"tool_result\"") && !raw.contains("mcpMeta");

        if !has_atlassian && !has_github && !typed {
            return;
        }

        /*
         * Seven substring searches, behind one.
         *
         * `WRITE_TOOLS` is only ever matched inside an Atlassian tool call, so
         * looking for them on every line was seven scans of the whole line to
         * answer a question that `mcp__atlassian__` settles in one.
         */
        let is_write_call = raw.contains("mcp__atlassian__")
            && WRITE_TOOLS.iter().any(|tool| raw.contains(tool));
        if is_write_call {
            self.remember_write(raw);
            /*
             * `"projectKey":"UPM"` proves the project without ever naming an
             * issue — and it is the only proof a session that *only files*
             * tickets ever produces. Without it the created keys were collected
             * and then dropped by the prefix filter, which is the worst of both.
             */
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
            // The site first: the two below build URLs from it, and a line that
            // carries both a `cloudId` and a key must not resolve the key
            // against a site it has not read yet.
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
        /*
         * A write's result is read in full, like a typed line.
         *
         * It is the only place a newly created issue's key appears, and it is
         * one line per write call — rare enough that scanning it whole costs
         * nothing measurable, where doing the same to every tool result was
         * what made this scanner three times the price of the scan it rides on.
         */
        if typed || is_write_result {
            self.bare_keys(raw, origin);
        }
    }

    /// Note the `tool_use` ids on a write call, so its result can be recognised.
    fn remember_write(&mut self, raw: &str) {
        const ID: &str = "\"id\":\"toolu";
        // Bounded like everything else here. 57 write calls is the busiest
        // session in the corpus, so this is far past any real conversation and
        // exists only so a malformed file cannot grow the set without end.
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

    /// `UPM-123` written in prose, held back until the prefix is confirmed.
    ///
    /// The filter is the whole reason this is worth doing: unfiltered, the
    /// corpus offers `UTF-8`, `SHA-256`, `CA4E628D-…`, `XIANFE-1`, `W22-…` and
    /// a hundred other shapes that fit the pattern and are not issues.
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

    /// A link to an issue, or nothing when this session never said where its
    /// Jira lives.
    ///
    /// **Empty rather than a guess.** A first version filled the host in with
    /// the literal `jira`, producing `https://jira/browse/UPM-12427` for every
    /// session that reached Jira only through MCP — a link that looks real,
    /// is clickable, and goes nowhere. A key with no URL is still worth
    /// listing; the panel shows it as text.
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
        // Keyed by the url, or by the label when there is no url — a session
        // with no known Atlassian site produces empty urls, and keying on those
        // would collapse every issue it mentions into one entry.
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

    /// `"key":"UPM-1" … "summary":"…"`, in both the shapes the corpus has.
    ///
    /// A tool result is JSON either way, but sometimes as an object the
    /// transcript nests and sometimes as a *string* the transcript escapes —
    /// 725 of the first and 976 of the second. Reading only one form would miss
    /// most of them, and which form a given call produces is not something the
    /// caller controls.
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

        // The title, where the transcript happened to record one. Attached at
        // the end rather than as each key arrives, because the record carrying
        // the summary is frequently a later line than the first mention.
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

    /*
     * `path_start` points at the `a` of `atlassian.net/…`, because that string
     * is part of the pattern being searched for — so what sits between the
     * scheme and it is the *subdomain* alone, `citrix.`, and the host is the
     * two put back together.
     *
     * **This is why nothing had a link.** A first version compared this
     * fragment against `atlassian.net` and, of course, never matched: the
     * result was that a `/browse/` URL never taught the session its site, so a
     * conversation whose only evidence was a URL — 674 of them in one file —
     * produced 60 references and not one link. It also meant `wiki_urls`
     * returned early every time, and **no Confluence page was ever found at
     * all**, against 88 in the corpus.
     */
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

/// A readable name for a Confluence page, which is the last path segment with
/// its `+` separators put back to spaces. Falls back to the id when the URL
/// carries no title, which is the shape the MCP server returns.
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
        // `UTF-8`, `SHA-256` and `CA4E628D-1` all fit the shape, and the corpus
        // is full of them — 1,527 `UTF-` alone. Nothing but a structured
        // mention makes a prefix real.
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
        // The bug that made every link empty: the host had to be rebuilt from
        // the subdomain, because the pattern being matched already contains
        // .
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
