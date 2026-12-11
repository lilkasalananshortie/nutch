use serde::Serialize;
use serde_json::Value;
use std::{
    collections::HashSet,
    fs,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexWindow {
    used_percent: f64,
    window_minutes: u64,
    resets_at: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexUsage {
    primary: Option<CodexWindow>,
    secondary: Option<CodexWindow>,
    plan_type: Option<String>,
    captured_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeUsage {
    tokens_today: u64,
    output_tokens_today: u64,
    messages_today: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentUsage {
    codex: Option<CodexUsage>,
    claude: Option<ClaudeUsage>,
}

fn jsonl_files(root: &Path, depth: u8, out: &mut Vec<(SystemTime, PathBuf)>) {
    let Ok(entries) = fs::read_dir(root) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(metadata) = entry.metadata() else { continue };
        if metadata.is_dir() && depth > 0 {
            jsonl_files(&path, depth - 1, out);
        } else if path.extension().is_some_and(|ext| ext == "jsonl") {
            if let Ok(modified) = metadata.modified() {
                out.push((modified, path));
            }
        }
    }
}

fn codex_window(value: &Value) -> Option<CodexWindow> {
    Some(CodexWindow {
        used_percent: value.get("used_percent")?.as_f64()?,
        window_minutes: value.get("window_minutes")?.as_u64()?,
        resets_at: value.get("resets_at")?.as_u64()?,
    })
}

/// Codex records its own plan usage in each session log; read the latest snapshot.
fn codex_usage(home: &Path) -> Option<CodexUsage> {
    let mut files = Vec::new();
    jsonl_files(&home.join(".codex").join("sessions"), 3, &mut files);
    files.sort_by(|a, b| b.0.cmp(&a.0));
    files.iter().take(5).find_map(|(_, path)| {
        let contents = fs::read_to_string(path).ok()?;
        contents.lines().rev().filter(|line| line.contains("\"rate_limits\"")).find_map(|line| {
            let entry: Value = serde_json::from_str(line).ok()?;
            let limits = entry.get("payload")?.get("rate_limits")?;
            let primary = limits.get("primary").and_then(codex_window);
            let secondary = limits.get("secondary").and_then(codex_window);
            if primary.is_none() && secondary.is_none() {
                return None;
            }
            Some(CodexUsage {
                primary,
                secondary,
                plan_type: limits.get("plan_type").and_then(Value::as_str).map(str::to_owned),
                captured_at: entry.get("timestamp").and_then(Value::as_str).unwrap_or_default().to_owned(),
            })
        })
    })
}

/// Claude Code transcripts carry token counts only; `since` is an ISO-8601 UTC timestamp.
fn claude_usage(home: &Path, since: &str) -> Option<ClaudeUsage> {
    let root = home.join(".claude").join("projects");
    if !root.is_dir() {
        return None;
    }
    let mut files = Vec::new();
    jsonl_files(&root, 3, &mut files);
    let cutoff = SystemTime::now() - Duration::from_secs(36 * 3600);
    let mut seen = HashSet::new();
    let mut usage = ClaudeUsage { tokens_today: 0, output_tokens_today: 0, messages_today: 0 };
    for (_, path) in files.into_iter().filter(|(modified, _)| *modified >= cutoff) {
        let Ok(contents) = fs::read_to_string(&path) else { continue };
        for line in contents.lines().filter(|line| line.contains("\"usage\"")) {
            let Ok(entry) = serde_json::from_str::<Value>(line) else { continue };
            // ISO-8601 UTC strings in the same format compare correctly as text.
            if entry.get("timestamp").and_then(Value::as_str).is_none_or(|stamp| stamp < since) {
                continue;
            }
            let Some(message) = entry.get("message") else { continue };
            // One API response is logged once per content block; count it once.
            if let Some(id) = message.get("id").and_then(Value::as_str) {
                if !seen.insert(id.to_owned()) {
                    continue;
                }
            }
            let Some(tokens) = message.get("usage") else { continue };
            let read = |key: &str| tokens.get(key).and_then(Value::as_u64).unwrap_or(0);
            let output = read("output_tokens");
            usage.tokens_today += read("input_tokens") + read("cache_creation_input_tokens") + output;
            usage.output_tokens_today += output;
            usage.messages_today += 1;
        }
    }
    Some(usage)
}

#[tauri::command]
pub async fn get_agent_usage(app: AppHandle, since: String) -> Result<AgentUsage, String> {
    let home = app.path().home_dir().map_err(|error| format!("Unable to resolve home folder: {error}"))?;
    tauri::async_runtime::spawn_blocking(move || AgentUsage {
        codex: codex_usage(&home),
        claude: claude_usage(&home, &since),
    })
    .await
    .map_err(|error| error.to_string())
}

const ACTIVE_WINDOW: Duration = Duration::from_secs(10 * 60);
// A turn that has written nothing for this long (interrupted, or waiting on a prompt) stops showing as running.
const STALE_AFTER: Duration = Duration::from_secs(3 * 60);
const TAIL_BYTES: u64 = 256 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSession {
    id: String,
    agent: String,
    project: String,
    /// "running", "done" (the turn finished cleanly) or "stale".
    state: String,
}

/// The last whole lines of a transcript; these files grow to many megabytes.
fn tail_lines(path: &Path) -> Vec<String> {
    let Ok(mut file) = fs::File::open(path) else { return Vec::new() };
    let length = file.metadata().map(|m| m.len()).unwrap_or(0);
    let start = length.saturating_sub(TAIL_BYTES);
    if file.seek(SeekFrom::Start(start)).is_err() {
        return Vec::new();
    }
    let mut buffer = Vec::new();
    if file.read_to_end(&mut buffer).is_err() {
        return Vec::new();
    }
    let text = String::from_utf8_lossy(&buffer);
    let mut lines: Vec<String> = text.lines().map(str::to_owned).collect();
    if start > 0 && !lines.is_empty() {
        lines.remove(0); // first line is cut mid-way
    }
    lines
}

fn project_name(cwd: Option<&str>) -> String {
    cwd.and_then(|value| value.rsplit(['\\', '/']).find(|part| !part.is_empty()))
        .unwrap_or("session")
        .to_owned()
}

/// Claude Code: the turn is over when the last message is an assistant reply that ended with end_turn.
pub(crate) fn claude_turn_state(lines: &[String]) -> Option<(bool, Option<String>)> {
    let entries: Vec<Value> = lines.iter().rev().filter_map(|line| serde_json::from_str(line).ok()).collect();
    let cwd = entries.iter().find_map(|entry| entry.get("cwd").and_then(Value::as_str)).map(str::to_owned);
    entries.iter().find_map(|entry| match entry.get("type").and_then(Value::as_str) {
        Some("assistant") => Some(entry.get("message").and_then(|m| m.get("stop_reason")).and_then(Value::as_str) != Some("end_turn")),
        Some("user") => Some(true),
        _ => None,
    })
    .map(|running| (running, cwd))
}

/// Codex: each turn logs task_started and then task_complete.
pub(crate) fn codex_turn_state(lines: &[String]) -> Option<bool> {
    lines.iter().rev().find_map(|line| {
        if !line.contains("task_") {
            return None;
        }
        let entry: Value = serde_json::from_str(line).ok()?;
        match entry.get("payload")?.get("type")?.as_str()? {
            "task_started" => Some(true),
            "task_complete" => Some(false),
            _ => None,
        }
    })
}

fn codex_cwd(path: &Path) -> Option<String> {
    let file = fs::File::open(path).ok()?;
    let mut first = String::new();
    std::io::BufRead::read_line(&mut std::io::BufReader::new(file), &mut first).ok()?;
    let entry: Value = serde_json::from_str(&first).ok()?;
    entry.get("payload")?.get("cwd")?.as_str().map(str::to_owned)
}

fn session_state(running: bool, modified: SystemTime) -> &'static str {
    let idle = SystemTime::now().duration_since(modified).unwrap_or_default();
    if !running { "done" } else if idle > STALE_AFTER { "stale" } else { "running" }
}

fn agent_sessions(home: &Path) -> Vec<AgentSession> {
    let cutoff = SystemTime::now() - ACTIVE_WINDOW;
    let mut sessions = Vec::new();
    let mut claude = Vec::new();
    // Depth 1: top-level session transcripts only, not subagent side files.
    jsonl_files(&home.join(".claude").join("projects"), 1, &mut claude);
    for (modified, path) in claude.into_iter().filter(|(modified, _)| *modified >= cutoff) {
        let Some((running, cwd)) = claude_turn_state(&tail_lines(&path)) else { continue };
        sessions.push(AgentSession {
            id: format!("claude:{}", path.file_stem().unwrap_or_default().to_string_lossy()),
            agent: "claude".into(),
            project: project_name(cwd.as_deref()),
            state: session_state(running, modified).into(),
        });
    }
    let mut codex = Vec::new();
    jsonl_files(&home.join(".codex").join("sessions"), 3, &mut codex);
    for (modified, path) in codex.into_iter().filter(|(modified, _)| *modified >= cutoff) {
        let Some(running) = codex_turn_state(&tail_lines(&path)) else { continue };
        sessions.push(AgentSession {
            id: format!("codex:{}", path.file_stem().unwrap_or_default().to_string_lossy()),
            agent: "codex".into(),
            project: project_name(codex_cwd(&path).as_deref()),
            state: session_state(running, modified).into(),
        });
    }
    sessions
}

#[tauri::command]
pub async fn get_agent_activity(app: AppHandle) -> Result<Vec<AgentSession>, String> {
    let home = app.path().home_dir().map_err(|error| format!("Unable to resolve home folder: {error}"))?;
    tauri::async_runtime::spawn_blocking(move || agent_sessions(&home))
        .await
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(raw: &[&str]) -> Vec<String> { raw.iter().map(|s| s.to_string()).collect() }

    #[test]
    fn reads_turn_state() {
        let running = lines(&[r#"{"type":"user","cwd":"C:\\x\\Nutch"}"#, r#"{"type":"assistant","message":{"stop_reason":"tool_use"}}"#, r#"{"type":"data-flow-records"}"#]);
        assert_eq!(claude_turn_state(&running), Some((true, Some("C:\\x\\Nutch".into()))));
        let done = lines(&[r#"{"type":"assistant","message":{"stop_reason":"end_turn"},"cwd":"/a/b"}"#, r#"{"type":"system"}"#]);
        assert_eq!(claude_turn_state(&done), Some((false, Some("/a/b".into()))));
        assert_eq!(project_name(Some("C:\\x\\Nutch")), "Nutch");
        let codex = lines(&[r#"{"payload":{"type":"task_started"}}"#, r#"{"payload":{"type":"task_complete"}}"#]);
        assert_eq!(codex_turn_state(&codex), Some(false));
        assert_eq!(codex_turn_state(&codex[..1]), Some(true));
    }
}
