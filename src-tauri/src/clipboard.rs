use std::sync::{
    Once,
    atomic::{AtomicBool, Ordering},
};
use tauri::{AppHandle, Emitter};

const MAX_CLIP_CHARS: usize = 10_000;
static WATCHING: AtomicBool = AtomicBool::new(false);
static START: Once = Once::new();

/// Opt-in clipboard history. Text is emitted to the UI only and never written to disk.
#[tauri::command]
pub fn set_clipboard_watch(app: AppHandle, enabled: bool) {
    WATCHING.store(enabled, Ordering::Relaxed);
    if enabled {
        START.call_once(|| {
            std::thread::spawn(move || watch(app));
        });
    }
}

#[cfg(windows)]
fn watch(app: AppHandle) {
    use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
    let mut last = unsafe { GetClipboardSequenceNumber() };
    loop {
        std::thread::sleep(std::time::Duration::from_millis(700));
        if !WATCHING.load(Ordering::Relaxed) {
            continue;
        }
        let sequence = unsafe { GetClipboardSequenceNumber() };
        if sequence == last {
            continue;
        }
        last = sequence;
        if let Some(text) = read_text() {
            let _ = app.emit("clipboard-text", text);
        }
    }
}

#[cfg(not(windows))]
fn watch(_app: AppHandle) {}

#[cfg(windows)]
fn read_text() -> Option<String> {
    use windows::Win32::{
        Foundation::{HANDLE, HGLOBAL},
        System::{
            DataExchange::{
                CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
                RegisterClipboardFormatW,
            },
            Memory::{GlobalLock, GlobalUnlock},
        },
    };
    use windows::core::w;
    const CF_UNICODETEXT: u32 = 13;

    unsafe {
        // Password managers mark secrets with these formats so history tools skip them.
        for marker in [
            w!("ExcludeClipboardContentFromMonitorProcessing"),
            w!("Clipboard Viewer Ignore"),
        ] {
            if IsClipboardFormatAvailable(RegisterClipboardFormatW(marker)).is_ok() {
                return None;
            }
        }
        IsClipboardFormatAvailable(CF_UNICODETEXT).ok()?;
        // Another app may hold the clipboard briefly; retry a few times.
        let opened = (0..5).any(|_| {
            OpenClipboard(None).is_ok() || {
                std::thread::sleep(std::time::Duration::from_millis(40));
                false
            }
        });
        if !opened {
            return None;
        }
        let text = GetClipboardData(CF_UNICODETEXT).ok().and_then(|handle: HANDLE| {
            let memory = HGLOBAL(handle.0);
            let pointer = GlobalLock(memory) as *const u16;
            if pointer.is_null() {
                return None;
            }
            let mut length = 0;
            while *pointer.add(length) != 0 {
                length += 1;
            }
            let value = String::from_utf16_lossy(std::slice::from_raw_parts(pointer, length));
            let _ = GlobalUnlock(memory);
            Some(value)
        });
        let _ = CloseClipboard();
        text.filter(|value| !value.trim().is_empty())
            .map(|value| value.chars().take(MAX_CLIP_CHARS).collect())
    }
}
