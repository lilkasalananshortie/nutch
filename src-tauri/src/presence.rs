use serde::Serialize;
use std::sync::{
    Once,
    atomic::{AtomicBool, Ordering},
};
use tauri::WebviewWindow;

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Presence {
    /// Another app (game, video, slideshow) covers the whole monitor.
    fullscreen: bool,
    /// Apps using the microphone / camera right now.
    microphone: Vec<String>,
    camera: Vec<String>,
}

#[cfg(windows)]
fn foreground_fullscreen(window: &WebviewWindow) -> bool {
    use windows::Win32::{
        Foundation::RECT,
        Graphics::Gdi::{GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow},
        UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, GetShellWindow, GetWindowRect},
    };
    unsafe {
        let foreground = GetForegroundWindow();
        if foreground.is_invalid() || foreground == GetShellWindow() || window.hwnd().is_ok_and(|own| own.0 == foreground.0) {
            return false;
        }
        let mut class = [0u16; 64];
        let length = GetClassNameW(foreground, &mut class) as usize;
        // The desktop itself is a full-screen window.
        if matches!(String::from_utf16_lossy(&class[..length]).as_str(), "Progman" | "WorkerW") {
            return false;
        }
        let mut rect = RECT::default();
        if GetWindowRect(foreground, &mut rect).is_err() {
            return false;
        }
        let monitor = MonitorFromWindow(foreground, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        if !GetMonitorInfoW(monitor, &mut info).as_bool() {
            return false;
        }
        let screen = info.rcMonitor;
        rect.left <= screen.left && rect.top <= screen.top && rect.right >= screen.right && rect.bottom >= screen.bottom
    }
}

/// "C:#Program Files#Discord#Discord.exe" -> "Discord"; "Microsoft.WindowsCamera_8wekyb3d8bbwe" -> "WindowsCamera".
pub(crate) fn app_label(key: &str) -> String {
    let last = key.rsplit('#').next().unwrap_or(key);
    let last = last.strip_suffix(".exe").or_else(|| last.strip_suffix(".EXE")).unwrap_or(last);
    let last = last.split('_').next().unwrap_or(last);
    last.rsplit('.').next().unwrap_or(last).to_owned()
}

/// Windows records LastUsedTimeStart/Stop per app; Stop == 0 means the device is in use now.
#[cfg(windows)]
fn apps_using(capability: &str) -> Vec<String> {
    use winreg::{RegKey, enums::HKEY_CURRENT_USER};
    let root = format!(r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\{capability}");
    let Ok(store) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(&root) else { return Vec::new() };
    let in_use = |key: &RegKey| {
        let start: u64 = key.get_value("LastUsedTimeStart").unwrap_or(0);
        let stop: u64 = key.get_value("LastUsedTimeStop").unwrap_or(1);
        start != 0 && stop == 0
    };
    let mut apps = Vec::new();
    for name in store.enum_keys().flatten() {
        let Ok(key) = store.open_subkey(&name) else { continue };
        if name == "NonPackaged" {
            for inner in key.enum_keys().flatten() {
                if key.open_subkey(&inner).is_ok_and(|app| in_use(&app)) {
                    apps.push(app_label(&inner));
                }
            }
        } else if in_use(&key) {
            apps.push(app_label(&name));
        }
    }
    apps.sort();
    apps.dedup();
    apps
}

#[cfg(windows)]
#[tauri::command]
pub async fn get_presence(window: WebviewWindow) -> Presence {
    let fullscreen = foreground_fullscreen(&window);
    tauri::async_runtime::spawn_blocking(move || Presence {
        fullscreen,
        microphone: apps_using("microphone"),
        camera: apps_using("webcam"),
    })
    .await
    .unwrap_or_default()
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn get_presence() -> Presence {
    Presence::default()
}

static HIDE_IN_FULLSCREEN: AtomicBool = AtomicBool::new(false);
static WATCH: Once = Once::new();

/// Hiding runs natively: a hidden webview may throttle timers and could never bring itself back.
#[tauri::command]
pub fn set_fullscreen_hide(window: WebviewWindow, enabled: bool) {
    HIDE_IN_FULLSCREEN.store(enabled, Ordering::Relaxed);
    WATCH.call_once(move || {
        std::thread::spawn(move || {
            let mut hidden = false;
            loop {
                let hide = HIDE_IN_FULLSCREEN.load(Ordering::Relaxed) && fullscreen_now(&window);
                if hide != hidden {
                    let _ = if hide { window.hide() } else { window.show() };
                    hidden = hide;
                }
                std::thread::sleep(std::time::Duration::from_millis(1_200));
            }
        });
    });
}

#[cfg(windows)]
fn fullscreen_now(window: &WebviewWindow) -> bool { foreground_fullscreen(window) }
#[cfg(not(windows))]
fn fullscreen_now(_window: &WebviewWindow) -> bool { false }

#[cfg(test)]
mod tests {
    #[test]
    fn labels_capability_apps() {
        assert_eq!(super::app_label("C:#Program Files#Discord#Discord.exe"), "Discord");
        assert_eq!(super::app_label("Microsoft.WindowsCamera_8wekyb3d8bbwe"), "WindowsCamera");
    }
}

#[cfg(all(test, windows))]
mod live {
    #[test]
    #[ignore = "reads this PC's registry"]
    fn reads_registry() {
        println!("mic={:?} cam={:?}", super::apps_using("microphone"), super::apps_using("webcam"));
    }
}
