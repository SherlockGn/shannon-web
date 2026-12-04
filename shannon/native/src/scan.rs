
use std::collections::BTreeSet;
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use rayon::prelude::*;
use serde::Deserialize;

use crate::error::{AppError, Result};
use crate::model::{Project, Session};
use crate::references::Collector;

/// How many lines to read when we only want the `cwd` out of a file.
const SNIFF_LINES: usize = 40;

/// Read buffer per session file. The default 8 KiB means a syscall every few
/// lines on these logs; 64 KiB cuts that by ~8x for a few bytes of memory.
const READ_BUFFER: usize = 64 * 1024;

/// `~/.claude/projects`, verified to exist.
pub fn projects_root() -> Result<PathBuf> {
    let home = dirs::home_dir().ok_or(AppError::NoHomeDir)?;
    let root = home.join(".claude").join("projects");
    if !root.is_dir() {
        return Err(AppError::NoClaudeDir(root.display().to_string()));
    }
    Ok(root)
}

#[derive(Deserialize)]
struct RawLine {
    #[serde(rename = "type")]
    kind: Option<String>,
    timestamp: Option<String>,
    cwd: Option<String>,
    #[serde(rename = "gitBranch")]
    git_branch: Option<String>,
    /// `true` on messages belonging to a subagent rather than the main thread.
    #[serde(rename = "isSidechain")]
    is_sidechain: Option<bool>,
    /// Only present on `{"type":"ai-title"}` lines.
    #[serde(rename = "aiTitle")]
    ai_title: Option<String>,
    #[serde(rename = "customTitle")]
    custom_title: Option<String>,
    /// Distinguishes the kinds of `{"type":"system"}` line from one another.
    subtype: Option<String>,
    content: Option<Content>,
    /// `{"kind":"human"}` on a genuinely typed turn. Recent versions only.
    origin: Option<Origin>,
    /// `"typed"` on a genuinely typed turn. Present in older versions too.
    #[serde(rename = "promptSource")]
    prompt_source: Option<String>,
    message: Option<RawMessage>,
}

#[derive(Deserialize)]
struct Origin {
    kind: Option<String>,
}

fn is_typed_by_human(line: &RawLine) -> bool {
    line.origin.as_ref().and_then(|o| o.kind.as_deref()) == Some("human")
        || line.prompt_source.as_deref() == Some("typed")
}

#[derive(Deserialize)]
struct RawMessage {
    model: Option<String>,
    content: Option<Content>,
    usage: Option<RawUsage>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Content {
    Text(String),
    Blocks(serde::de::IgnoredAny),
}

#[derive(Deserialize)]
struct RawUsage {
    #[serde(default)]
    input_tokens: u64,
    #[serde(default)]
    output_tokens: u64,
    #[serde(default)]
    cache_creation_input_tokens: u64,
    #[serde(default)]
    cache_read_input_tokens: u64,
}

/// Summarise every project directory, newest activity first.
pub fn list_projects() -> Result<Vec<Project>> {
    let root = projects_root()?;

    let dirs: Vec<PathBuf> = fs::read_dir(&root)?
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| path.is_dir())
        .collect();

    let mut projects: Vec<Project> = dirs
        .par_iter()
        .filter_map(|dir| summarize_project(dir).ok())
        .collect();

    // Newest first; projects we couldn't date sink to the bottom.
    projects.sort_by(|a, b| b.last_active.cmp(&a.last_active));
    Ok(projects)
}

fn summarize_project(dir: &Path) -> Result<Project> {
    let id = file_name(dir);

    let mut transcript_bytes = 0u64;
    let mut session_count = 0usize;
    // Track the newest file so we can both report `last_active` and sniff its
    // `cwd` — the newest file is the most likely to be non-empty and current.
    let mut newest: Option<(i64, PathBuf)> = None;

    for entry in fs::read_dir(dir)?.filter_map(|e| e.ok()) {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };

        session_count += 1;
        transcript_bytes += meta.len();

        let modified = meta.modified().ok().and_then(to_unix_millis);
        if let Some(ms) = modified {
            if newest.as_ref().is_none_or(|(best, _)| ms > *best) {
                newest = Some((ms, path));
            }
        }
    }

    // The transcripts are the small part: sidecar directories holding subagent
    // logs and offloaded tool results routinely account for most of the space.
    let total_bytes = dir_size(dir);

    let last_active = newest.as_ref().map(|(ms, _)| *ms);
    let path = newest.as_ref().and_then(|(_, p)| sniff_cwd(p));

    Ok(Project {
        name: display_name(path.as_deref(), &id),
        id,
        path,
        session_count,
        total_bytes,
        transcript_bytes,
        last_active,
    })
}

fn dir_size(dir: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    entries
        .filter_map(|e| e.ok())
        .map(|entry| match entry.file_type() {
            Ok(ft) if ft.is_dir() => dir_size(&entry.path()),
            Ok(ft) if ft.is_file() => entry.metadata().map(|m| m.len()).unwrap_or(0),
            _ => 0,
        })
        .sum()
}

fn sniff_cwd(path: &Path) -> Option<String> {
    let file = File::open(path).ok()?;
    let mut reader = BufReader::with_capacity(READ_BUFFER, file);
    let mut buf = String::new();

    for _ in 0..SNIFF_LINES {
        buf.clear();
        // `read_line` appends into our buffer and returns bytes read; 0 == EOF.
        // Reusing one `String` avoids an allocation per line, unlike `.lines()`.
        match reader.read_line(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(_) => {}
        }
        if let Ok(line) = serde_json::from_str::<RawLine>(&buf) {
            if let Some(cwd) = line.cwd {
                return Some(cwd);
            }
        }
    }
    None
}

/// Last path segment of the real cwd, falling back to the encoded directory name.
fn display_name(path: Option<&str>, id: &str) -> String {
    path.and_then(|p| p.rsplit(['\\', '/']).find(|seg| !seg.is_empty()))
        .unwrap_or(id)
        .to_string()
}

/// Fully parse every session in one project, newest first.
pub fn list_sessions(project_id: &str) -> Result<Vec<Session>> {
    let root = projects_root()?;
    let dir = root.join(project_id);

    // `project_id` arrives from the frontend, so refuse anything that isn't a
    // plain directory name — otherwise `..\..\somewhere` would escape the root.
    if project_id.contains(['/', '\\']) || !dir.is_dir() {
        return Err(AppError::UnknownProject(project_id.to_string()));
    }

    let files: Vec<PathBuf> = fs::read_dir(&dir)?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("jsonl"))
        .collect();

    let mut sessions: Vec<Session> = files
        .par_iter()
        .filter_map(|path| parse_session(path, project_id).ok())
        .collect();

    sessions.sort_by(|a, b| b.ended_at.cmp(&a.ended_at));
    Ok(sessions)
}

fn parse_session(path: &Path, project_id: &str) -> Result<Session> {
    let size = fs::metadata(path)?.len();
    let id = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| file_name(path));

    let mut session = Session::empty(id, project_id.to_string(), size);

    // Claude Code parks subagent transcripts and offloaded tool results in a
    // sibling directory sharing the session's UUID: `<uuid>.jsonl` + `<uuid>/`.
    let sidecar = path.with_extension("");
    if sidecar.is_dir() {
        session.sidecar_bytes = dir_size(&sidecar);
        session.subagent_count = count_jsonl(&sidecar.join("subagents"));
    }

    // A set gives us dedup and sorted order for free; sessions rarely use more
    // than two or three models, so the tree overhead is irrelevant.
    let mut models = BTreeSet::new();

    // Rides along with the read below rather than taking a pass of its own —
    // see `references.rs` for what that saves.
    let mut refs = Collector::default();

    let mut reader = BufReader::with_capacity(READ_BUFFER, File::open(path)?);
    let mut buf = String::new();

    loop {
        buf.clear();
        match reader.read_line(&mut buf) {
            Ok(0) => break,
            Ok(_) => {}
            // A single bad line (e.g. invalid UTF-8 mid-write) shouldn't discard
            // everything we've already learned about the session.
            Err(_) => break,
        }

        let trimmed = buf.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(line) = serde_json::from_str::<RawLine>(trimmed) else {
            continue;
        };

        // Both flags are read here, before the field moves below partially move
        // `line` out and make it un-borrowable.
        let is_sidechain = line.is_sidechain.unwrap_or(false);
        let is_human_turn = is_typed_by_human(&line);

        refs.line(
            trimmed,
            line.kind.as_deref() == Some("user") && !is_sidechain,
            line.timestamp.as_deref().and_then(parse_timestamp),
        );

        if let Some(ms) = line.timestamp.as_deref().and_then(parse_timestamp) {
            // Lines are appended chronologically, but be defensive and take
            // the true min/max rather than assuming first and last.
            session.started_at = Some(session.started_at.map_or(ms, |t: i64| t.min(ms)));
            session.ended_at = Some(session.ended_at.map_or(ms, |t: i64| t.max(ms)));
        }
        if session.cwd.is_none() {
            session.cwd = line.cwd;
        }
        if let Some(branch) = line.git_branch {
            // Later lines win: a session can switch branches partway through,
            // and the current branch is the more useful thing to show.
            session.git_branch = Some(branch);
        }

        match line.kind.as_deref() {
            // Claude rewrites the title as the session evolves; keep the last.
            Some("ai-title") => session.title = line.ai_title,

            Some("custom-title") => session.custom_title = line.custom_title,

            Some("system") if line.subtype.as_deref() == Some("away_summary") => {
                if let Some(Content::Text(text)) = line.content {
                    let trimmed = strip_recap_hint(&text);
                    if !trimmed.is_empty() {
                        session.recap = Some(trimmed);
                    }
                }
            }

            Some("user") if !is_sidechain && is_human_turn => {
                if let Some(Content::Text(text)) = line.message.and_then(|m| m.content) {
                    session.user_messages += 1;
                    if session.first_prompt.is_none() {
                        session.first_prompt = Some(truncate_chars(text.trim(), 200));
                    }
                }
            }

            Some("assistant") if !is_sidechain => {
                session.assistant_messages += 1;
                if let Some(message) = line.message {
                    if let Some(model) = message.model {
                        models.insert(model);
                    }
                    if let Some(u) = message.usage {
                        session.usage.input += u.input_tokens;
                        session.usage.output += u.output_tokens;
                        session.usage.cache_creation += u.cache_creation_input_tokens;
                        session.usage.cache_read += u.cache_read_input_tokens;
                    }
                }
            }

            _ => {}
        }
    }

    session.models = models.into_iter().collect();
    session.references = refs.finish();
    Ok(session)
}

/// Count `.jsonl` files directly inside `dir`; 0 if it doesn't exist.
fn count_jsonl(dir: &Path) -> usize {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    entries
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("jsonl"))
        .count()
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn to_unix_millis(time: SystemTime) -> Option<i64> {
    time.duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_millis() as i64)
}

/// Parse an RFC 3339 timestamp (`2026-08-03T02:53:49.045Z`) to unix millis.
fn parse_timestamp(raw: &str) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(raw)
        .ok()
        .map(|dt| dt.timestamp_millis())
}

fn strip_recap_hint(text: &str) -> String {
    let cleaned = match text.rfind("(disable recaps") {
        Some(at) => &text[..at],
        None => text,
    };
    cleaned.trim().to_string()
}

/// Truncate by characters, not bytes — slicing a `String` mid-codepoint panics,
/// and these prompts are frequently CJK (3 bytes per char).
fn truncate_chars(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    s.chars().take(max).collect::<String>() + "…"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn truncate_respects_char_boundaries() {
        assert_eq!(truncate_chars("hello", 10), "hello");
        assert_eq!(truncate_chars("提交脚本改动", 3), "提交脚…");
    }

    #[test]
    fn timestamps_parse_to_millis() {
        assert_eq!(parse_timestamp("2026-08-03T02:53:49.045Z"), Some(1785725629045));
        // Offsets must normalise to UTC, not be dropped.
        assert_eq!(
            parse_timestamp("2026-08-03T10:53:49.045+08:00"),
            Some(1785725629045)
        );
        assert_eq!(parse_timestamp("not a date"), None);
    }

    #[test]
    fn only_typed_turns_count_as_human() {
        let human = |json: &str| {
            is_typed_by_human(&serde_json::from_str::<RawLine>(json).expect("valid line"))
        };

        // Recent transcripts carry `origin`.
        assert!(human(r#"{"type":"user","origin":{"kind":"human"},"promptSource":"typed"}"#));
        // Older ones only carry `promptSource`.
        assert!(human(r#"{"type":"user","promptSource":"typed"}"#));

        // Synthetic lines carry neither, whatever they hold in `content`.
        assert!(!human(
            r#"{"type":"user","message":{"content":"<system-reminder> ..."}}"#
        ));
        assert!(!human(
            r#"{"type":"user","message":{"content":"<local-command-caveat>..."}}"#
        ));
        // A queued/pasted prompt is not a typed turn either.
        assert!(!human(r#"{"type":"user","promptSource":"queue"}"#));
    }

    #[test]
    fn display_name_prefers_real_path() {
        assert_eq!(
            display_name(Some(r"C:\Users\me\Dev\citrix.cloud.wem.wem"), "fallback"),
            "citrix.cloud.wem.wem"
        );
        assert_eq!(display_name(None, "C--Users-me-Dev-upm"), "C--Users-me-Dev-upm");
        // Trailing separator shouldn't yield an empty name.
        assert_eq!(display_name(Some(r"C:\Users\me\Dev\"), "fallback"), "Dev");
    }

    /// Not an assertion so much as a stopwatch: run with
    /// `cargo test -- --ignored --nocapture` against the real ~/.claude.
    #[test]
    #[ignore]
    fn benchmark_real_corpus() {
        let start = std::time::Instant::now();
        let projects = list_projects().expect("scan projects");
        println!("{} projects in {:?}\n", projects.len(), start.elapsed());

        let mb = |b: u64| b as f64 / 1_048_576.0;
        let mut grand_total = 0u64;

        for p in &projects {
            let t = std::time::Instant::now();
            let sessions = list_sessions(&p.id).expect("scan sessions");
            grand_total += p.total_bytes;
            let subagents: usize = sessions.iter().map(|s| s.subagent_count).sum();
            println!(
                "  {:<30} {:>3} sess {:>4} subagents {:>7.1} MB total ({:>6.1} MB transcripts)  {:?}",
                p.name,
                sessions.len(),
                subagents,
                mb(p.total_bytes),
                mb(p.transcript_bytes),
                t.elapsed()
            );
        }
        println!(
            "\ntotal {:.1} MB across {} projects in {:?}",
            mb(grand_total),
            projects.len(),
            start.elapsed()
        );
    }
}
