use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Meeting {
    title: String,
    /// Unix milliseconds.
    starts_at: i64,
    location: String,
}

/// FILETIME-style 100ns ticks since 1601 -> Unix ms.
fn unix_ms(ticks: i64) -> i64 { (ticks - 116_444_736_000_000_000) / 10_000 }

#[cfg(windows)]
fn next_meeting_blocking() -> Result<Option<Meeting>, String> {
    use windows::ApplicationModel::Appointments::{AppointmentManager, AppointmentStoreAccessType};
    use windows::Foundation::{DateTime, TimeSpan};
    let store = AppointmentManager::RequestStoreAsync(AppointmentStoreAccessType::AllCalendarsReadOnly)
        .and_then(|op| op.get())
        .map_err(|error| format!("Windows Calendar is not available to Nutch: {error}"))?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as i64;
    let start = DateTime { UniversalTime: now * 10_000 + 116_444_736_000_000_000 };
    let day = TimeSpan { Duration: 24 * 60 * 60 * 10_000_000 };
    let found = store.FindAppointmentsAsync(start, day).and_then(|op| op.get()).map_err(|error| error.to_string())?;
    let mut next: Option<Meeting> = None;
    for appointment in found {
        if appointment.AllDay().unwrap_or(false) { continue; }
        let Ok(time) = appointment.StartTime() else { continue };
        let starts_at = unix_ms(time.UniversalTime);
        if starts_at < now || next.as_ref().is_some_and(|m| m.starts_at <= starts_at) { continue; }
        next = Some(Meeting {
            title: appointment.Subject().map(|s| s.to_string()).unwrap_or_default(),
            starts_at,
            location: appointment.Location().map(|s| s.to_string()).unwrap_or_default(),
        });
    }
    Ok(next)
}

/// The next timed event in the next 24 hours from calendars synced to Windows (Outlook, Google via the Calendar app).
#[tauri::command]
pub async fn next_meeting() -> Result<Option<Meeting>, String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(next_meeting_blocking).await.map_err(|error| error.to_string())?;
    #[cfg(not(windows))]
    Ok(None)
}

#[cfg(all(test, windows))]
mod live {
    #[test]
    #[ignore = "reads this PC's calendar"]
    fn reads_calendar() { println!("calendar={:?}", super::next_meeting_blocking()); }
}
