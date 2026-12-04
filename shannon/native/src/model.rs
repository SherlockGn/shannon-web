//! Data types that cross the Rust <-> TypeScript boundary.
//!
//! Everything here derives `Serialize` so Tauri can hand it to the WebView as
//! JSON. `#[serde(rename_all = "camelCase")]` keeps the Rust side idiomatic
//! (`session_count`) while the frontend sees idiomatic JS (`sessionCount`).

use serde::Serialize;

/// One project == one directory under `~/.claude/projects/`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    /// The on-disk directory name, e.g. `C--Users-xianfengy-Dev-upm`.
    /// This is also the stable key the frontend passes back to `list_sessions`.
    pub id: String,

    /// The real working directory, recovered from the `cwd` field inside a
    /// session file. `None` if we could not sniff one (empty/corrupt project).
    ///
    /// We cannot derive this from `id`: the encoding replaces `\`, `:` and `.`
    /// all with `-`, so `citrix.cloud.wem.wem` and `citrix/cloud/wem/wem`
    /// collapse to the same string. The encoding is lossy; the file content is not.
    pub path: Option<String>,

    /// Last path segment of `path` (or `id` as a fallback) for display.
    pub name: String,

    /// Number of top-level `<uuid>.jsonl` transcripts. Note this is *not* the
    /// number of `.jsonl` files under the directory: each session may also own
    /// a `<uuid>/` sidecar full of subagent transcripts.
    pub session_count: usize,

    /// Recursive size of the whole project directory — transcripts, sidecars
    /// and `memory/` alike. This is the number that matters for cleanup.
    pub total_bytes: u64,

    /// Of `total_bytes`, how much is the top-level transcripts themselves.
    /// The remainder is sidecar and memory data.
    pub transcript_bytes: u64,

    /// Newest session mtime, as unix milliseconds.
    pub last_active: Option<i64>,
}

/// Where a reference came from, which is the whole of whether it is worth
/// showing.
///
/// Measured over the corpus, and the numbers are why this field exists at all:
/// one session carried **574** distinct Jira keys because a single
/// `searchJiraIssuesUsingJql` dropped a whole result set into the transcript.
/// Split by origin, the same session's user-typed keys were ten.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ReferenceOrigin {
    /// In something a person typed. The strongest signal there is.
    Typed,
    /// Made or changed by this session — `createJiraIssue`, `createConfluencePage`,
    /// `updateConfluencePage`, `editJiraIssue` and their neighbours.
    ///
    /// Ranked with `Typed` rather than below it, and that is a correction: an
    /// earlier rule kept only what the user typed, which would have dropped
    /// every ticket Claude was *asked to file* — the key does not exist until
    /// the tool answers, so it can only ever arrive in a result. 57
    /// `createJiraIssue` calls in the corpus say that is not a rare shape.
    Written,
    /// Read or searched. Kept, but this is the noisy majority.
    Seen,
}

/// What kind of thing a reference points at.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ReferenceKind {
    Jira,
    Confluence,
    /// A pull request or an issue on GitHub.
    Github,
}

/// One external thing this session mentioned, made or changed.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reference {
    pub kind: ReferenceKind,
    /// What to show: `UPM-12524`, a PR as `owner/repo#3021`, a page title or id.
    pub label: String,
    /// Where it opens. Always absolute — the frontend never builds one.
    pub url: String,
    pub origin: ReferenceOrigin,

    /// The issue's own title, when the transcript happens to carry it.
    ///
    /// **Free, which is the only reason it is here.** Asking Jira would need a
    /// live session, the Atlassian MCP and a model turn; the summary is already
    /// on disk beside the key, because whatever fetched or filed the issue
    /// wrote the whole record into the transcript. Measured across the corpus:
    /// 725 unescaped `key`/`summary` pairs and 976 escaped ones, in 51 files.
    ///
    /// None for a key that was only ever mentioned in passing, which is
    /// ordinary — a Confluence page needs none, since its title is its label.
    pub summary: Option<String>,

    /// When this was last mentioned, in unix milliseconds.
    ///
    /// What each group is ordered by, newest first. Taken from the transcript
    /// line rather than from the file's mtime, so a key touched early in a long
    /// session sorts where it belongs instead of with everything else.
    pub at: Option<i64>,
}

/// One session == one `<uuid>.jsonl` file inside a project directory.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    /// The file stem, which is the session UUID Claude Code uses for `--resume`.
    pub id: String,
    pub project_id: String,

    /// Claude's own generated title (`{"type":"ai-title", ...}` line), if present.
    pub title: Option<String>,

    /// The most recent "where you left off" recap, if the session idled.
    ///
    /// Claude Code writes these as `{"type":"system","subtype":"away_summary"}`
    /// while you are away. Two sentences: what got done, and what is next.
    pub recap: Option<String>,

    /// What the user named the session with `/rename`, if they did.
    ///
    /// Written as its own `{"type":"custom-title"}` line and kept separate from
    /// the generated one: a person who named a session meant it, so it wins
    /// wherever both exist.
    pub custom_title: Option<String>,

    /// The first human-typed prompt, used as a fallback label when there is
    /// no `ai-title`.
    pub first_prompt: Option<String>,

    pub cwd: Option<String>,
    pub git_branch: Option<String>,

    /// Distinct models seen in this session, sorted and deduplicated.
    pub models: Vec<String>,

    /// Genuinely typed turns only. Subagent messages, tool results and the
    /// synthetic `user` lines Claude Code injects (system reminders, slash
    /// command output, image attachments) are all excluded.
    pub user_messages: usize,
    pub assistant_messages: usize,

    /// Unix milliseconds, from the first / last line carrying a timestamp.
    pub started_at: Option<i64>,
    pub ended_at: Option<i64>,

    /// Size of the `<uuid>.jsonl` transcript itself.
    pub size_bytes: u64,

    /// Size of the `<uuid>/` sidecar directory (subagent transcripts and
    /// offloaded tool results). Frequently dwarfs `size_bytes`.
    pub sidecar_bytes: u64,

    /// Subagent transcripts found in `<uuid>/subagents/`.
    pub subagent_count: usize,

    /// Jira issues, Confluence pages and GitHub links this session touched.
    ///
    /// Collected in the read loop that was already running, so it costs no
    /// extra I/O — the alternative was a second full pass per session on
    /// demand, measured at 194–307 ms for the 16–30 MB transcripts here.
    ///
    /// Bounded: see `MAX_REFERENCES`. A session that searched Jira can mention
    /// hundreds, and an index entry is held in memory for every session in
    /// every project.
    pub references: Vec<Reference>,

    pub usage: TokenUsage,
}

impl Session {
    /// A session with only the facts we know before reading any lines.
    pub fn empty(id: String, project_id: String, size_bytes: u64) -> Self {
        Self {
            id,
            project_id,
            title: None,
            custom_title: None,
            recap: None,
            first_prompt: None,
            cwd: None,
            git_branch: None,
            models: Vec::new(),
            user_messages: 0,
            assistant_messages: 0,
            started_at: None,
            ended_at: None,
            size_bytes,
            sidecar_bytes: 0,
            subagent_count: 0,
            references: Vec::new(),
            usage: TokenUsage::default(),
        }
    }
}

/// Token counters summed across every assistant message in a session.
#[derive(Debug, Clone, Copy, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenUsage {
    pub input: u64,
    pub output: u64,
    pub cache_creation: u64,
    pub cache_read: u64,
}
