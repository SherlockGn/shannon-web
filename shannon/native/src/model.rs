
use serde::Serialize;

/// One project == one directory under `~/.claude/projects/`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    /// The on-disk directory name, e.g. `C--Users-xianfengy-Dev-upm`.
    /// This is also the stable key the frontend passes back to `list_sessions`.
    pub id: String,

    pub path: Option<String>,

    /// Last path segment of `path` (or `id` as a fallback) for display.
    pub name: String,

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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ReferenceOrigin {
    /// In something a person typed. The strongest signal there is.
    Typed,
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

    pub summary: Option<String>,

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

    pub recap: Option<String>,

    pub custom_title: Option<String>,

    /// The first human-typed prompt, used as a fallback label when there is
    /// no `ai-title`.
    pub first_prompt: Option<String>,

    pub cwd: Option<String>,
    pub git_branch: Option<String>,

    /// Distinct models seen in this session, sorted and deduplicated.
    pub models: Vec<String>,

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
