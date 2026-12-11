use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RadioState {
    /// "wifi" or "bluetooth".
    kind: String,
    on: bool,
}

/// Loudest sample on the default speakers right now, 0..1. Drives the media visualizer.
#[cfg(windows)]
#[tauri::command]
pub async fn get_audio_peak() -> f32 {
    tauri::async_runtime::spawn_blocking(|| unsafe {
        use windows::Win32::Media::Audio::{Endpoints::IAudioMeterInformation, IMMDeviceEnumerator, MMDeviceEnumerator, eMultimedia, eRender};
        use windows::Win32::System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx};
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let meter: IAudioMeterInformation = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia).ok()?.Activate(CLSCTX_ALL, None).ok()?;
        meter.GetPeakValue().ok()
    })
    .await
    .ok()
    .flatten()
    .unwrap_or(0.0)
}

#[cfg(windows)]
fn radio_kind(kind: windows::Devices::Radios::RadioKind) -> Option<&'static str> {
    use windows::Devices::Radios::RadioKind;
    match kind {
        RadioKind::WiFi => Some("wifi"),
        RadioKind::Bluetooth => Some("bluetooth"),
        _ => None,
    }
}

#[cfg(windows)]
fn radios() -> Result<Vec<windows::Devices::Radios::Radio>, String> {
    use windows::Devices::Radios::{Radio, RadioAccessStatus};
    let access = Radio::RequestAccessAsync().and_then(|op| op.get()).map_err(|error| error.to_string())?;
    if access != RadioAccessStatus::Allowed {
        return Err("Windows did not let Nutch control radios".into());
    }
    Ok(Radio::GetRadiosAsync().and_then(|op| op.get()).map_err(|error| error.to_string())?.into_iter().collect())
}

#[cfg(windows)]
fn list_blocking() -> Result<Vec<RadioState>, String> {
    use windows::Devices::Radios::RadioState as State;
    Ok(radios()?
        .into_iter()
        .filter_map(|radio| Some(RadioState { kind: radio_kind(radio.Kind().ok()?)?.into(), on: radio.State().ok()? == State::On }))
        .collect())
}

#[cfg(windows)]
#[tauri::command]
pub async fn get_radios() -> Result<Vec<RadioState>, String> {
    tauri::async_runtime::spawn_blocking(list_blocking).await.map_err(|error| error.to_string())?
}

#[cfg(windows)]
#[tauri::command]
pub async fn set_radio(kind: String, on: bool) -> Result<Vec<RadioState>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use windows::Devices::Radios::RadioState as State;
        for radio in radios()? {
            if radio.Kind().ok().and_then(radio_kind) == Some(kind.as_str()) {
                radio.SetStateAsync(if on { State::On } else { State::Off }).and_then(|op| op.get()).map_err(|error| error.to_string())?;
            }
        }
        list_blocking()
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn get_audio_peak() -> f32 { 0.0 }
#[cfg(not(windows))]
#[tauri::command]
pub async fn get_radios() -> Result<Vec<RadioState>, String> { Ok(Vec::new()) }
#[cfg(not(windows))]
#[tauri::command]
pub async fn set_radio(_kind: String, _on: bool) -> Result<Vec<RadioState>, String> { Ok(Vec::new()) }

#[cfg(all(test, windows))]
mod live {
    #[test]
    #[ignore = "reads this PC's radios and audio"]
    fn reads_radios() {
        println!("radios={:?}", super::list_blocking());
        println!("peak={:?}", tauri::async_runtime::block_on(super::get_audio_peak()));
    }
}
