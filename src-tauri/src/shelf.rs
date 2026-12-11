use serde::Serialize;
use std::{fs, path::PathBuf, time::UNIX_EPOCH};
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
