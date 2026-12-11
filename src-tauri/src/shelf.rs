use serde::Serialize;
use std::{fs, path::{Path, PathBuf}, time::UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const MAX_ITEMS: usize = 12;
const IMAGE_EXTENSIONS: [&str; 6] = ["png", "jpg", "jpeg", "gif", "webp", "bmp"];
// Browsers write partial downloads under these names; they are not usable files yet.
const PARTIAL_EXTENSIONS: [&str; 4] = ["crdownload", "part", "tmp", "partial"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentFile {
    path: String,
    name: String,
    size_bytes: u64,
    modified_at: u64,
    is_image: bool,
}

fn folder(app: &AppHandle, kind: &str) -> Result<PathBuf, String> {
    let paths = app.path();
    match kind {
        "screenshots" => paths.picture_dir().map(|dir| dir.join("Screenshots")),
        "downloads" => paths.download_dir(),
        _ => return Err("Unknown shelf folder".into()),
    }
    .map_err(|error| format!("Unable to resolve the {kind} folder: {error}"))
}

#[tauri::command]
pub async fn list_recent_files(app: AppHandle, kind: String) -> Result<Vec<RecentFile>, String> {
    let directory = folder(&app, &kind)?;
    let Ok(entries) = fs::read_dir(&directory) else {
        return Ok(Vec::new());
    };
    let mut files: Vec<RecentFile> = entries
        .flatten()
        .filter_map(|entry| {
            let metadata = entry.metadata().ok()?;
            if !metadata.is_file() {
                return None;
            }
            let path = entry.path();
            let extension = path
                .extension()
                .and_then(|value| value.to_str())
                .unwrap_or_default()
                .to_ascii_lowercase();
            let name = entry.file_name().to_string_lossy().into_owned();
            if PARTIAL_EXTENSIONS.contains(&extension.as_str()) || name.starts_with('.') || name.eq_ignore_ascii_case("desktop.ini") {
                return None;
            }
            let modified_at = metadata
                .modified()
                .ok()?
                .duration_since(UNIX_EPOCH)
                .ok()?
                .as_millis() as u64;
            Some(RecentFile {
                path: path.to_string_lossy().into_owned(),
                name,
                size_bytes: metadata.len(),
                modified_at,
                is_image: IMAGE_EXTENSIONS.contains(&extension.as_str()),
            })
        })
        .collect();
    files.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
    files.truncate(MAX_ITEMS);
    Ok(files)
}

// Opening these runs code, so Nutch only reveals them in Explorer.
const EXECUTABLE_EXTENSIONS: [&str; 14] = ["exe", "msi", "bat", "cmd", "com", "ps1", "vbs", "vbe", "js", "jse", "wsf", "scr", "lnk", "hta"];

fn describe(path: &Path) -> Option<RecentFile> {
    let metadata = fs::metadata(path).ok()?;
    if !metadata.is_file() {
        return None;
    }
    let extension = path.extension().and_then(|value| value.to_str()).unwrap_or_default().to_ascii_lowercase();
    Some(RecentFile {
        path: path.to_string_lossy().into_owned(),
        name: path.file_name()?.to_string_lossy().into_owned(),
        size_bytes: metadata.len(),
        modified_at: metadata.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64,
        is_image: IMAGE_EXTENSIONS.contains(&extension.as_str()),
    })
}

/// Files dropped onto Nutch. Returns the ones that still exist and lets the UI show their thumbnails.
#[tauri::command]
pub fn stash_files(app: AppHandle, paths: Vec<String>) -> Vec<RecentFile> {
    paths
        .iter()
        .take(50)
        .filter_map(|path| {
            let file = describe(Path::new(path))?;
            let _ = app.asset_protocol_scope().allow_file(&file.path);
            Some(file)
        })
        .collect()
}

pub(crate) fn is_executable(path: &Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .is_some_and(|ext| EXECUTABLE_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
}

/// Open a file with its default app, or show it selected in Explorer.
#[tauri::command]
pub fn open_file(path: String, reveal: bool) -> Result<bool, String> {
    let target = Path::new(&path);
    if !target.is_file() {
        return Err("That file no longer exists".into());
    }
    if reveal || is_executable(target) {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{}\"", path.replace('"', "")))
            .spawn()
            .map_err(|error| format!("Unable to open Explorer: {error}"))?;
        return Ok(false);
    }
    use windows::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    use windows::core::{HSTRING, w};
    let result = unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(path.as_str()), None, None, SW_SHOWNORMAL) };
    // ShellExecute reports success with a value above 32.
    if result.0 as isize > 32 { Ok(true) } else { Err("Windows could not open that file".into()) }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveDownload {
    name: String,
    size_bytes: u64,
}

/// Browser downloads still in progress: partial files written to within the last minute.
#[tauri::command]
pub async fn active_downloads(app: AppHandle) -> Result<Vec<ActiveDownload>, String> {
    let directory = folder(&app, "downloads")?;
    let Ok(entries) = fs::read_dir(&directory) else { return Ok(Vec::new()) };
    let now = std::time::SystemTime::now();
    Ok(entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            let extension = path.extension()?.to_str()?.to_ascii_lowercase();
            if !matches!(extension.as_str(), "crdownload" | "part" | "partial") {
                return None;
            }
            let metadata = entry.metadata().ok()?;
            if now.duration_since(metadata.modified().ok()?).ok()?.as_secs() > 60 {
                return None;
            }
            Some(ActiveDownload { name: path.file_stem()?.to_string_lossy().into_owned(), size_bytes: metadata.len() })
        })
        .collect())
}

#[cfg(test)]
mod tests {
    #[test]
    fn blocks_opening_executables() {
        assert!(super::is_executable(std::path::Path::new("C:/d/setup.EXE")));
        assert!(super::is_executable(std::path::Path::new("C:/d/run.ps1")));
        assert!(!super::is_executable(std::path::Path::new("C:/d/brief.pdf")));
    }
}

/// Save pasted clipboard content (an image or text) as a file so it can live in the stash.
#[tauri::command]
pub fn save_paste(app: AppHandle, extension: String, data: Vec<u8>) -> Result<String, String> {
    if !matches!(extension.as_str(), "png" | "txt") {
        return Err("Only images and text can be pasted".into());
    }
    if data.is_empty() || data.len() > 25 * 1024 * 1024 {
        return Err("That paste is empty or too large".into());
    }
    let directory = app.path().app_local_data_dir().map_err(|error| error.to_string())?.join("stash");
    fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    let stamp = std::time::SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
    let path = directory.join(format!("Pasted {stamp}.{extension}"));
    fs::write(&path, data).map_err(|error| format!("Unable to save the paste: {error}"))?;
    Ok(path.to_string_lossy().into_owned())
}
