use std::path::Path;
use std::sync::Arc;

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::monitor::MonitorManager;
use crate::types::{
    AppSettings, AppSettingsPatch, FolderSyncResult, LogEntry, RoomItem, SearchAnchorResult,
    SystemHealth, WebhookTestResult,
};

pub struct AppState {
    pub monitor: Arc<MonitorManager>,
}

#[tauri::command]
pub async fn rooms_list(state: State<'_, AppState>) -> Result<Vec<RoomItem>, String> {
    Ok(state.monitor.get_rooms().await)
}

#[tauri::command]
pub async fn rooms_add(state: State<'_, AppState>, input: String) -> Result<RoomItem, String> {
    state.monitor.add_room(&input).await
}

#[tauri::command]
pub async fn rooms_remove(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.monitor.remove_room(&id).await
}

#[tauri::command]
pub async fn rooms_toggle_monitor(
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> Result<RoomItem, String> {
    state.monitor.toggle_monitor(&id, enabled).await
}

#[tauri::command]
pub async fn rooms_start_manual(state: State<'_, AppState>, id: String) -> Result<RoomItem, String> {
    state.monitor.start_manual_record(&id).await
}

#[tauri::command]
pub async fn rooms_stop(state: State<'_, AppState>, id: String) -> Result<RoomItem, String> {
    state.monitor.stop_record(&id).await
}

#[tauri::command]
pub async fn rooms_sync_folders(
    state: State<'_, AppState>,
    target_dir: Option<String>,
    auto_discover: Option<bool>,
) -> Result<FolderSyncResult, String> {
    Ok(state
        .monitor
        .sync_folders(target_dir, false, auto_discover.unwrap_or(false))
        .await)
}

#[tauri::command]
pub async fn rooms_search(
    state: State<'_, AppState>,
    keyword: String,
) -> Result<Vec<SearchAnchorResult>, String> {
    state.monitor.search_anchors(&keyword).await
}

#[tauri::command]
pub async fn settings_get(state: State<'_, AppState>) -> Result<AppSettings, String> {
    Ok(state.monitor.get_settings().await)
}

#[tauri::command]
pub async fn settings_update(
    state: State<'_, AppState>,
    patch: AppSettingsPatch,
) -> Result<AppSettings, String> {
    state.monitor.update_settings(patch).await
}

#[tauri::command]
pub async fn settings_pick_output_dir(app: AppHandle) -> Result<Option<String>, String> {
    let picked = app.dialog().file().blocking_pick_folder();
    Ok(picked.map(|p| p.to_string()))
}

#[tauri::command]
pub async fn settings_test_webhook(state: State<'_, AppState>) -> Result<WebhookTestResult, String> {
    Ok(state.monitor.test_webhook().await)
}

#[tauri::command]
pub async fn system_health(state: State<'_, AppState>) -> Result<SystemHealth, String> {
    Ok(state.monitor.get_health().await)
}

#[tauri::command]
pub async fn system_open_folder(app: AppHandle, target_path: String) -> Result<(), String> {
    let trimmed = target_path.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    if !Path::new(trimmed).exists() {
        tokio::fs::create_dir_all(trimmed)
            .await
            .map_err(|e| format!("建立資料夾失敗：{e}"))?;
    }
    app.opener()
        .open_path(trimmed, None::<&str>)
        .map_err(|e| format!("無法開啟資料夾：{e}"))
}

#[tauri::command]
pub async fn logs_list(state: State<'_, AppState>) -> Result<Vec<LogEntry>, String> {
    Ok(state.monitor.get_logs().await)
}

#[tauri::command]
pub async fn logs_clear(state: State<'_, AppState>) -> Result<(), String> {
    state.monitor.clear_logs().await;
    Ok(())
}
