//! Optional Claude Code Notification hook: Claude Code itself reports when it waits for permission,
//! instead of Nutch guessing from a quiet transcript.
use serde_json::{Value, json};
use std::{fs, path::{Path, PathBuf}, time::SystemTime};
use tauri::{AppHandle, Manager};

const MARKER: &str = "nutch-claude-hook.ps1";

pub(crate) fn signal_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|error| error.to_string())?.join("agent-signals"))
}

fn claude_settings(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().home_dir().map_err(|error| error.to_string())?.join(".claude").join("settings.json"))
}

fn script(signals: &Path) -> String {
    format!(
        "$data = [Console]::In.ReadToEnd()\r\n\
         try {{ $id = (($data | ConvertFrom-Json).session_id) -replace '[^A-Za-z0-9-]', '' }} catch {{ exit 0 }}\r\n\
         if (-not $id) {{ exit 0 }}\r\n\
         $dir = '{}'\r\n\
         New-Item -ItemType Directory -Force $dir | Out-Null\r\n\
         [IO.File]::WriteAllText((Join-Path $dir \"$id.json\"), $data)\r\n",
        signals.display().to_string().replace('\'', "''")
    )
}

fn has_hook(settings: &Value) -> bool {
    settings.pointer("/hooks/Notification").and_then(Value::as_array).is_some_and(|groups| groups.iter().any(|group| group.to_string().contains(MARKER)))
}

pub(crate) fn add_hook(settings: &mut Value, command: &str) {
    if has_hook(settings) { return; }
    let root = settings.as_object_mut().expect("settings is an object");
    let hooks = root.entry("hooks").or_insert_with(|| json!({}));
    let list = hooks.as_object_mut().map(|h| h.entry("Notification").or_insert_with(|| json!([])));
    if let Some(Value::Array(groups)) = list {
        groups.push(json!({ "hooks": [{ "type": "command", "command": command }] }));
    }
}

pub(crate) fn remove_hook(settings: &mut Value) {
    if let Some(Value::Array(groups)) = settings.pointer_mut("/hooks/Notification") {
        groups.retain(|group| !group.to_string().contains(MARKER));
    }
}

fn read_settings(path: &Path) -> Result<Value, String> {
    let value = match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text).map_err(|_| "Claude Code settings.json is not valid JSON; Nutch left it unchanged")?,
        Err(_) => json!({}),
    };
    if value.is_object() { Ok(value) } else { Err("Claude Code settings.json is not an object; Nutch left it unchanged".into()) }
}

fn write_settings(path: &Path, value: &Value) -> Result<(), String> {
    if path.exists() {
        fs::copy(path, path.with_extension("json.nutch-backup")).map_err(|error| format!("Unable to back up settings: {error}"))?;
    }
    let temporary = path.with_extension("json.nutch-tmp");
    fs::write(&temporary, serde_json::to_string_pretty(value).map_err(|error| error.to_string())?).map_err(|error| error.to_string())?;
    fs::rename(&temporary, path).map_err(|error| format!("Unable to save Claude Code settings: {error}"))
}

#[tauri::command]
pub fn claude_hook_installed(app: AppHandle) -> bool {
    claude_settings(&app).and_then(|path| read_settings(&path)).is_ok_and(|value| has_hook(&value))
}

#[tauri::command]
pub fn set_claude_hook(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let path = claude_settings(&app)?;
    let mut settings = read_settings(&path)?;
    if enabled {
        let signals = signal_dir(&app)?;
        let script_path = app.path().app_local_data_dir().map_err(|error| error.to_string())?.join(MARKER);
        fs::create_dir_all(&signals).map_err(|error| error.to_string())?;
        fs::write(&script_path, script(&signals)).map_err(|error| format!("Unable to write the hook script: {error}"))?;
        let command = format!("powershell -NoProfile -ExecutionPolicy Bypass -File \"{}\"", script_path.display().to_string().replace('\\', "/"));
        add_hook(&mut settings, &command);
    } else {
        remove_hook(&mut settings);
        // Without the signal folder Nutch falls back to guessing from the transcript.
        let _ = fs::remove_dir_all(signal_dir(&app)?);
    }
    fs::create_dir_all(path.parent().ok_or("Invalid Claude Code folder")?).map_err(|error| error.to_string())?;
    write_settings(&path, &settings)?;
    Ok(has_hook(&settings))
}

/// Some(true) when Claude Code reported a permission prompt after the transcript last changed.
pub(crate) fn hook_waiting(signals: &Path, session: &str, transcript_modified: SystemTime) -> Option<bool> {
    let path = signals.join(format!("{session}.json"));
    let signaled = fs::metadata(&path).and_then(|m| m.modified()).ok()?;
    let message: Value = serde_json::from_str(&fs::read_to_string(&path).ok()?).ok()?;
    let permission = message.get("message").and_then(Value::as_str).is_some_and(|text| text.contains("permission"));
    Some(permission && signaled >= transcript_modified)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_and_removes_hook_without_touching_others() {
        let mut settings = json!({ "model": "x", "hooks": { "Notification": [{ "hooks": [{ "type": "command", "command": "other" }] }], "Stop": [] } });
        add_hook(&mut settings, "powershell -File C:/a/nutch-claude-hook.ps1");
        add_hook(&mut settings, "powershell -File C:/a/nutch-claude-hook.ps1");
        assert_eq!(settings.pointer("/hooks/Notification").unwrap().as_array().unwrap().len(), 2);
        remove_hook(&mut settings);
        assert_eq!(settings, json!({ "model": "x", "hooks": { "Notification": [{ "hooks": [{ "type": "command", "command": "other" }] }], "Stop": [] } }));
        let mut empty = json!({});
        add_hook(&mut empty, "powershell -File nutch-claude-hook.ps1");
        assert!(has_hook(&empty));
    }

    #[test]
    fn hook_script_writes_session_file() {
        let dir = std::env::temp_dir().join(format!("nutch-hook-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let script_path = std::env::temp_dir().join(format!("nutch-hook-test-{}.ps1", std::process::id()));
        fs::write(&script_path, script(&dir)).unwrap();
        let mut child = std::process::Command::new("powershell")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(&script_path)
            .stdin(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        use std::io::Write;
        child.stdin.take().unwrap().write_all(br#"{"session_id":"abc-123","message":"Claude needs your permission to use Bash"}"#).unwrap();
        assert!(child.wait().unwrap().success());
        assert_eq!(hook_waiting(&dir, "abc-123", SystemTime::UNIX_EPOCH), Some(true));
        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_file(&script_path);
    }
}
