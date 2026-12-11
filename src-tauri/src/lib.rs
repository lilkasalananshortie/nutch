mod agents;
mod calendar;
mod claude_hook;
mod audio;
mod clipboard;
mod backup;
mod battery;
mod media;
mod metrics;
mod notes;
mod planner;
mod presence;
mod radios;
mod settings;
mod shelf;
mod system_notifications;
mod window;

use agents::{get_agent_activity, get_agent_usage, open_agent_project};
use audio::{get_master_volume, set_master_volume, set_mute_state, start_audio_listener};
use backup::{export_backup, restore_backup};
use battery::get_battery_status;
use clipboard::set_clipboard_watch;
use media::{control_media, get_media_status};
use metrics::get_system_stats;
use notes::{delete_note, list_notes, save_note};
use planner::{delete_planner_item, list_planner_items, save_planner_item};
use calendar::next_meeting;
use claude_hook::{claude_hook_installed, set_claude_hook};
use radios::{get_audio_peak, get_radios, set_radio};
use presence::{get_presence, set_fullscreen_hide};
use settings::{load_settings, save_settings};
use shelf::{active_downloads, list_recent_files, open_file, save_paste, stash_files};
use system_notifications::get_windows_notifications;
use tauri::Manager;
use window::{list_monitors, reposition_notch, set_notch_geometry, open_customizer};

#[tauri::command]
fn quit_nutch(app: tauri::AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn start_audio_events(app: tauri::AppHandle) {
    start_audio_listener(app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_drag::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            // The updater turns on once a signing public key is in tauri.conf.json (see docs/updates.md).
            if app.config().plugins.0.contains_key("updater") {
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_always_on_top(true);
                let _ = window.set_skip_taskbar(true);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_battery_status,
            get_master_volume,
            set_master_volume,
            set_mute_state,
            start_audio_events,
            get_media_status,
            control_media,
            get_system_stats,
            list_notes,
            save_note,
            delete_note,
            list_planner_items,
            save_planner_item,
            delete_planner_item,
            load_settings,
            save_settings,
            set_notch_geometry,
            reposition_notch,
            list_monitors,
            quit_nutch,
            export_backup,
            restore_backup,
            list_recent_files,
            stash_files,
            save_paste,
            open_file,
            active_downloads,
            set_clipboard_watch,
            get_agent_usage,
            get_agent_activity,
            open_agent_project,
            get_presence,
            open_customizer,
            next_meeting,
            get_audio_peak,
            get_radios,
            set_radio,
            claude_hook_installed,
            set_claude_hook,
            set_fullscreen_hide,
            get_windows_notifications
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nutch");
}
