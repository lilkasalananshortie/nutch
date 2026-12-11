use serde::Serialize;

const MAX_NOTIFICATIONS: usize = 30;
// FILETIME counts 100ns ticks since 1601; this is the gap to the Unix epoch in ms.
const FILETIME_UNIX_OFFSET_MS: i64 = 11_644_473_600_000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsNotification {
    id: String,
    app: String,
    title: String,
    body: String,
    arrived_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsNotifications {
    /// "api" when Windows granted listener access, "database" for the best-effort fallback.
    source: String,
    items: Vec<WindowsNotification>,
}

#[cfg(windows)]
fn from_listener() -> Result<Vec<WindowsNotification>, String> {
    use windows::UI::Notifications::{
        KnownNotificationBindings, NotificationKinds,
        Management::{UserNotificationListener, UserNotificationListenerAccessStatus},
    };
    let _com = unsafe { windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED) };
    let error = |e: windows::core::Error| e.to_string();
    let listener = UserNotificationListener::Current().map_err(error)?;
    let status = listener.RequestAccessAsync().and_then(|op| op.get()).map_err(error)?;
    if status != UserNotificationListenerAccessStatus::Allowed {
        return Err("Windows denied notification listener access".into());
    }
    let generic = KnownNotificationBindings::ToastGeneric().map_err(error)?;
    let list = listener
        .GetNotificationsAsync(NotificationKinds::Toast)
        .and_then(|op| op.get())
        .map_err(error)?;
    let mut items = Vec::new();
    for notification in list {
        let app = notification
            .AppInfo()
            .and_then(|info| info.DisplayInfo())
            .and_then(|display| display.DisplayName())
            .map(|name| name.to_string())
            .unwrap_or_else(|_| "Windows".into());
        let texts: Vec<String> = notification
            .Notification()
            .and_then(|toast| toast.Visual())
            .and_then(|visual| visual.GetBinding(&generic))
            .and_then(|binding| binding.GetTextElements())
            .map(|elements| elements.into_iter().filter_map(|text| text.Text().ok()).map(|text| text.to_string()).collect())
            .unwrap_or_default();
        let arrived_at = notification
            .CreationTime()
            .map(|time| time.UniversalTime / 10_000 - FILETIME_UNIX_OFFSET_MS)
            .unwrap_or_default();
        items.push(WindowsNotification {
            id: notification.Id().map(|id| id.to_string()).unwrap_or_default(),
            app,
            title: texts.first().cloned().unwrap_or_default(),
            body: texts.iter().skip(1).cloned().collect::<Vec<_>>().join("\n"),
            arrived_at,
        });
    }
    items.sort_by(|a, b| b.arrived_at.cmp(&a.arrived_at));
    items.truncate(MAX_NOTIFICATIONS);
    Ok(items)
}

fn xml_unescape(value: &str) -> String {
    value
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

/// Text content of every `<text ...>...</text>` element in a toast payload.
fn toast_texts(xml: &str) -> Vec<String> {
    let mut texts = Vec::new();
    let mut rest = xml;
    while let Some(start) = rest.find("<text") {
        rest = &rest[start + 5..];
        // Skip lookalike tags such as <textBox>.
        if !rest.starts_with(['>', ' ', '/']) {
            continue;
        }
        let Some(open_end) = rest.find('>') else { break };
        if rest[..open_end].ends_with('/') {
            rest = &rest[open_end + 1..];
            continue;
        }
        rest = &rest[open_end + 1..];
        let Some(close) = rest.find("</text>") else { break };
        let text = xml_unescape(rest[..close].trim());
        if !text.is_empty() {
            texts.push(text);
        }
        rest = &rest[close + 7..];
    }
    texts
}

/// "MSTeams_8wekyb3d8bbwe!MSTeams" -> "MSTeams", "Windows.Defender.SecurityCenter" -> "SecurityCenter".
fn app_label(primary_id: &str) -> String {
    let id = primary_id.rsplit('!').next().unwrap_or(primary_id);
    id.rsplit(['.', '\\']).next().unwrap_or(id).to_owned()
}

/// Best-effort fallback: read a private copy of the Windows notification database.
/// The schema is undocumented and may change between Windows releases.
#[cfg(windows)]
fn from_database() -> Result<Vec<WindowsNotification>, String> {
    let local = std::env::var("LOCALAPPDATA").map_err(|_| "LOCALAPPDATA is not set".to_string())?;
    let source = std::path::Path::new(&local).join("Microsoft/Windows/Notifications/wpndatabase.db");
    let copy_dir = std::env::temp_dir().join(format!("nutch-wpn-{}", std::process::id()));
    std::fs::create_dir_all(&copy_dir).map_err(|e| e.to_string())?;
    let copy = copy_dir.join("wpndatabase.db");
    let result = (|| {
        std::fs::copy(&source, &copy).map_err(|e| format!("Unable to read the notification database: {e}"))?;
        for suffix in ["-wal", "-shm"] {
            let side = source.with_file_name(format!("wpndatabase.db{suffix}"));
            let _ = std::fs::copy(&side, copy_dir.join(format!("wpndatabase.db{suffix}")));
        }
        let db = rusqlite::Connection::open(&copy).map_err(|e| e.to_string())?;
        let mut statement = db
            .prepare(
                "SELECT n.Id, h.PrimaryId, n.Payload, n.ArrivalTime FROM Notification n \
                 JOIN NotificationHandler h ON h.RecordId = n.HandlerId \
                 WHERE n.Type = 'toast' ORDER BY n.ArrivalTime DESC LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;
        let rows = statement
            .query_map([MAX_NOTIFICATIONS as i64], |row| {
                let payload: Vec<u8> = row.get(2)?;
                let texts = toast_texts(&String::from_utf8_lossy(&payload));
                Ok(WindowsNotification {
                    id: row.get::<_, i64>(0)?.to_string(),
                    app: app_label(&row.get::<_, String>(1)?),
                    title: texts.first().cloned().unwrap_or_default(),
                    body: texts.iter().skip(1).cloned().collect::<Vec<_>>().join("\n"),
                    arrived_at: row.get::<_, i64>(3)? / 10_000 - FILETIME_UNIX_OFFSET_MS,
                })
            })
            .map_err(|e| e.to_string())?;
        Ok(rows.flatten().filter(|item| !item.title.is_empty()).collect())
    })();
    // The copy holds other apps' notification text; never leave it behind.
    let _ = std::fs::remove_dir_all(&copy_dir);
    result
}

#[cfg(windows)]
#[tauri::command]
pub async fn get_windows_notifications() -> Result<WindowsNotifications, String> {
    tauri::async_runtime::spawn_blocking(|| match from_listener() {
        Ok(items) => Ok(WindowsNotifications { source: "api".into(), items }),
        Err(_) => from_database().map(|items| WindowsNotifications { source: "database".into(), items }),
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn get_windows_notifications() -> Result<WindowsNotifications, String> {
    Err("Windows notifications are only available on Windows".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_toast_payload() {
        let xml = r#"<toast><visual><binding template="ToastGeneric"><text id="1">Build &amp; test</text><text/><textBox/><text>Done</text></binding></visual></toast>"#;
        assert_eq!(toast_texts(xml), vec!["Build & test", "Done"]);
        assert_eq!(app_label("MSTeams_8wekyb3d8bbwe!MSTeams"), "MSTeams");
        assert_eq!(app_label("Windows.Defender.SecurityCenter"), "SecurityCenter");
    }
}
