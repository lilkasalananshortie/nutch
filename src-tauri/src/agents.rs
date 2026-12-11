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
// A turn that has written nothing for this long (interrupted, or abandoned) stops showing at all.
const STALE_AFTER: Duration = Duration::from_secs(10 * 60);
// A tool call with no result for this long is almost always an approval prompt waiting on the user.
const WAITING_AFTER: Duration = Duration::from_secs(15);
const TAIL_BYTES: u64 = 256 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSession {
    id: String,
    agent: String,
    project: String,
    /// "running", "waiting" (needs the user), "done" (the turn finished cleanly) or "stale".
    state: String,
    /// What the agent is doing now, e.g. "Editing Notch.tsx".
    detail: String,
    #[serde(skip)]
    cwd: Option<String>,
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

fn file_name(path: &str) -> &str {
    path.rsplit(['\\', '/']).next().unwrap_or(path)
}

/// A short, human description of a tool call.
pub(crate) fn describe_tool(name: &str, input: &Value) -> String {
    let path = input.get("file_path").or_else(|| input.get("path")).or_else(|| input.get("notebook_path")).and_then(Value::as_str);
    match (name, path) {
        ("Edit" | "Write" | "MultiEdit" | "NotebookEdit" | "apply_patch", Some(path)) => format!("Editing {}", file_name(path)),
        ("Edit" | "Write" | "MultiEdit" | "apply_patch", None) => "Editing files".into(),
        ("Read", Some(path)) => format!("Reading {}", file_name(path)),
        ("Bash" | "PowerShell" | "exec" | "exec_command" | "shell", _) => "Running a command".into(),
        ("Grep" | "Glob", _) => "Searching code".into(),
        ("WebFetch" | "WebSearch", _) => "Browsing the web".into(),
        ("Agent" | "Task", _) => "Running a subagent".into(),
        (other, _) if other.starts_with("mcp__") => "Using a connector".into(),
        _ => "Working".into(),
    }
}

#[derive(Debug, PartialEq)]
pub(crate) struct TurnState {
    pub running: bool,
    /// The last tool call has no result yet.
    pub pending_tool: bool,
    pub detail: String,
    pub cwd: Option<String>,
}

/// Claude Code: the turn is over when the last message is an assistant reply that ended with end_turn.
pub(crate) fn claude_turn_state(lines: &[String]) -> Option<TurnState> {
    let entries: Vec<Value> = lines.iter().rev().filter_map(|line| serde_json::from_str(line).ok()).collect();
    let cwd = entries.iter().find_map(|entry| entry.get("cwd").and_then(Value::as_str)).map(str::to_owned);
    let last = entries.iter().find(|entry| matches!(entry.get("type").and_then(Value::as_str), Some("assistant" | "user")))?;
    // Stopped by the user: not running and nothing to announce.
    if last.to_string().contains("[Request interrupted by user") {
        return None;
    }
    let message = last.get("message");
    let blocks: Vec<&Value> = message.and_then(|m| m.get("content")).and_then(Value::as_array).map(|a| a.iter().collect()).unwrap_or_default();
    let is_assistant = last.get("type").and_then(Value::as_str) == Some("assistant");
    let running = !is_assistant || message.and_then(|m| m.get("stop_reason")).and_then(Value::as_str) != Some("end_turn");
    let pending_tool = is_assistant && blocks.iter().any(|block| block.get("type").and_then(Value::as_str) == Some("tool_use"));
    // Describe the newest tool call, even when its result has already come back.
    let detail = entries
        .iter()
        .filter(|entry| entry.get("type").and_then(Value::as_str) == Some("assistant"))
        .find_map(|entry| {
            entry.get("message")?.get("content")?.as_array()?.iter().rev().find_map(|block| {
                (block.get("type")?.as_str()? == "tool_use").then(|| describe_tool(block.get("name").and_then(Value::as_str).unwrap_or(""), block.get("input").unwrap_or(&Value::Null)))
            })
        })
        .unwrap_or_else(|| "Thinking".into());
    Some(TurnState { running, pending_tool: running && pending_tool, detail, cwd })
}

/// Codex: each turn logs task_started and then task_complete; tool calls are response items.
pub(crate) fn codex_turn_state(lines: &[String]) -> Option<TurnState> {
    let entries: Vec<Value> = lines.iter().rev().filter(|line| line.contains("task_") || line.contains("call")).filter_map(|line| serde_json::from_str(line).ok()).collect();
    let kind = |entry: &Value| entry.get("payload").and_then(|p| p.get("type")).and_then(Value::as_str).map(str::to_owned);
    let running = entries.iter().find_map(|entry| match kind(entry).as_deref() {
        Some("task_started") => Some(true),
        Some("task_complete") => Some(false),
        _ => None,
    })?;
    let last_call = entries.iter().find(|entry| kind(entry).is_some_and(|k| k.ends_with("call") || k.ends_with("call_output")));
    let pending_tool = running && last_call.and_then(kind).is_some_and(|k| !k.ends_with("_output"));
    let detail = entries
        .iter()
        .find(|entry| kind(entry).is_some_and(|k| k.ends_with("call")))
        .and_then(|entry| entry.get("payload")?.get("name")?.as_str().map(|name| describe_tool(name, &Value::Null)))
        .unwrap_or_else(|| "Thinking".into());
    Some(TurnState { running, pending_tool, detail, cwd: None })
}

fn codex_cwd(path: &Path) -> Option<String> {
    let file = fs::File::open(path).ok()?;
    let mut first = String::new();
    std::io::BufRead::read_line(&mut std::io::BufReader::new(file), &mut first).ok()?;
    let entry: Value = serde_json::from_str(&first).ok()?;
    entry.get("payload")?.get("cwd")?.as_str().map(str::to_owned)
}

fn session_state(turn: &TurnState, modified: SystemTime) -> &'static str {
    let idle = SystemTime::now().duration_since(modified).unwrap_or_default();
    if !turn.running {
        "done"
    } else if idle > STALE_AFTER {
        "stale"
    } else if turn.pending_tool && idle > WAITING_AFTER {
        "waiting"
    } else {
        "running"
    }
}

fn agent_sessions(home: &Path, signals: Option<&Path>) -> Vec<AgentSession> {
    let cutoff = SystemTime::now() - ACTIVE_WINDOW;
    let mut sessions = Vec::new();
    let mut claude = Vec::new();
    // Depth 1: top-level session transcripts only, not subagent side files.
    jsonl_files(&home.join(".claude").join("projects"), 1, &mut claude);
    for (modified, path) in claude.into_iter().filter(|(modified, _)| *modified >= cutoff) {
        let Some(turn) = claude_turn_state(&tail_lines(&path)) else { continue };
        let stem = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
        let mut state = session_state(&turn, modified);
        // With the Claude Code hook connected, its report replaces the quiet-transcript guess.
        if let Some(signals) = signals.filter(|dir| dir.is_dir()) {
            if state == "waiting" || state == "running" {
                state = if crate::claude_hook::hook_waiting(signals, &stem, modified).unwrap_or(false) { "waiting" } else { "running" };
            }
        }
        sessions.push(AgentSession {
            id: format!("claude:{stem}"),
            agent: "claude".into(),
            project: project_name(turn.cwd.as_deref()),
            state: state.into(),
            detail: turn.detail,
            cwd: turn.cwd,
        });
    }
    let mut codex = Vec::new();
    jsonl_files(&home.join(".codex").join("sessions"), 3, &mut codex);
    for (modified, path) in codex.into_iter().filter(|(modified, _)| *modified >= cutoff) {
        let Some(turn) = codex_turn_state(&tail_lines(&path)) else { continue };
        let cwd = codex_cwd(&path);
        sessions.push(AgentSession {
            id: format!("codex:{}", path.file_stem().unwrap_or_default().to_string_lossy()),
            agent: "codex".into(),
            project: project_name(cwd.as_deref()),
            state: session_state(&turn, modified).into(),
            detail: turn.detail,
            cwd,
        });
    }
    sessions
}

fn home(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().home_dir().map_err(|error| format!("Unable to resolve home folder: {error}"))
}

#[tauri::command]
pub async fn get_agent_activity(app: AppHandle) -> Result<Vec<AgentSession>, String> {
    let home = home(&app)?;
    let signals = crate::claude_hook::signal_dir(&app).ok();
    tauri::async_runtime::spawn_blocking(move || agent_sessions(&home, signals.as_deref()))
        .await
        .map_err(|error| error.to_string())
}

/// Open the folder a session works in. The path comes from the transcript, never from the UI.
#[tauri::command]
pub async fn open_agent_project(app: AppHandle, id: String) -> Result<(), String> {
    let home = home(&app)?;
    let cwd = tauri::async_runtime::spawn_blocking(move || agent_sessions(&home, None).into_iter().find(|session| session.id == id).and_then(|session| session.cwd))
        .await
        .map_err(|error| error.to_string())?
        .ok_or("That agent session has no project folder")?;
    if !Path::new(&cwd).is_dir() {
        return Err("The project folder no longer exists".into());
    }
    std::process::Command::new("explorer.exe")
        .arg(&cwd)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Unable to open the folder: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(raw: &[&str]) -> Vec<String> { raw.iter().map(|s| s.to_string()).collect() }

    #[test]
    fn reads_claude_turn_state() {
        let working = lines(&[
            r#"{"type":"user","cwd":"C:\\x\\Nutch"}"#,
            r#"{"type":"assistant","message":{"stop_reason":"tool_use","content":[{"type":"tool_use","name":"Edit","input":{"file_path":"C:\\x\\Notch.tsx"}}]}}"#,
            r#"{"type":"data-flow-records"}"#,
        ]);
        let turn = claude_turn_state(&working).unwrap();
        assert!(turn.running && turn.pending_tool);
        assert_eq!(turn.detail, "Editing Notch.tsx");
        assert_eq!(project_name(turn.cwd.as_deref()), "Nutch");

        let after_result = lines(&[working[1].as_str(), r#"{"type":"user","message":{"content":[{"type":"tool_result"}]}}"#]);
        let turn = claude_turn_state(&after_result).unwrap();
        assert!(turn.running && !turn.pending_tool);
        assert_eq!(turn.detail, "Editing Notch.tsx");

        let done = lines(&[r#"{"type":"assistant","message":{"stop_reason":"end_turn","content":[{"type":"text"}]},"cwd":"/a/b"}"#, r#"{"type":"system"}"#]);
        let turn = claude_turn_state(&done).unwrap();
        assert!(!turn.running && !turn.pending_tool);
    }

    #[test]
    fn reads_codex_turn_state() {
        let pending = lines(&[r#"{"payload":{"type":"task_started"}}"#, r#"{"payload":{"type":"custom_tool_call","name":"exec"}}"#]);
        let turn = codex_turn_state(&pending).unwrap();
        assert!(turn.running && turn.pending_tool);
        assert_eq!(turn.detail, "Running a command");
        let answered = lines(&[pending[0].as_str(), pending[1].as_str(), r#"{"payload":{"type":"custom_tool_call_output"}}"#]);
        assert!(!codex_turn_state(&answered).unwrap().pending_tool);
        let finished = lines(&[answered[2].as_str(), r#"{"payload":{"type":"task_complete"}}"#]);
        assert!(!codex_turn_state(&finished).unwrap().running);
    }
}

#[cfg(all(test, windows))]
mod live {
    #[test]
    #[ignore = "reads this PC's agent transcripts"]
    fn lists_live_sessions() {
        let home = std::path::PathBuf::from(std::env::var("USERPROFILE").unwrap());
        for session in super::agent_sessions(&home, None) { println!("live={session:?}"); }
    }
}
