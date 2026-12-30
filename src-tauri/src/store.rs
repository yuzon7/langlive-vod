use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;
use uuid::Uuid;

use crate::types::{AppSettings, RoomItem, RoomStatus};

const MAX_LOG_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedRoom {
    pub id: String,
    pub room_id: String,
    pub raw_input: String,
    pub anchor_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bio: Option<String>,
    pub auto_monitor: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_folder: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameHistoryEntry {
    pub room_id: String,
    pub old_folder_name: String,
    pub new_folder_name: String,
    pub old_folder_path: String,
    pub new_folder_path: String,
    pub renamed_at: i64,
}

pub struct AppStore {
    data_dir: PathBuf,
    logs_dir: PathBuf,
    log_file_path: PathBuf,
    settings_path: PathBuf,
    rooms_path: PathBuf,
    rename_history_path: PathBuf,
    write_lock: Mutex<()>,
}

impl AppStore {
    pub fn new() -> Self {
        // Keep exact %APPDATA%\langlive-vod path for 100% seamless migration from v1.0.0
        let base_dir = dirs::config_dir()
            .unwrap_or_else(|| dirs::home_dir().unwrap_or_default().join(".langlive-vod"))
            .join("langlive-vod");
        Self::with_base_dir(base_dir)
    }

    pub fn with_base_dir(base_dir: PathBuf) -> Self {
        let data_dir = base_dir.join("data");
        let logs_dir = base_dir.join("logs");
        let log_file_path = logs_dir.join("app.log");
        let settings_path = data_dir.join("settings.json");
        let rooms_path = data_dir.join("rooms.json");
        let rename_history_path = data_dir.join(".rename-history.json");

        Self {
            data_dir,
            logs_dir,
            log_file_path,
            settings_path,
            rooms_path,
            rename_history_path,
            write_lock: Mutex::new(()),
        }
    }

    async fn atomic_write_json<T: Serialize>(&self, path: &Path, data: &T) -> Result<(), String> {
        let _guard = self.write_lock.lock().await;
        tokio::fs::create_dir_all(&self.data_dir)
            .await
            .map_err(|e| format!("建立資料目錄失敗：{e}"))?;

        let serialized = serde_json::to_string_pretty(data)
            .map_err(|e| format!("序列化 JSON 失敗：{e}"))?;

        let tmp_name = format!(
            "{}.{}.tmp",
            path.file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("data"),
            Uuid::new_v4()
        );
        let tmp_path = self.data_dir.join(tmp_name);
        tokio::fs::write(&tmp_path, serialized.as_bytes())
            .await
            .map_err(|e| format!("寫入暫存設定檔失敗：{e}"))?;

        if let Err(err) = tokio::fs::rename(&tmp_path, path).await {
            // On Windows, rename over existing file may need remove first on some filesystems
            let _ = tokio::fs::remove_file(path).await;
            tokio::fs::rename(&tmp_path, path)
                .await
                .map_err(|e| format!("更新設定檔失敗（{err} / {e}）"))?;
        }
        Ok(())
    }

    pub async fn init(&self) -> (AppSettings, Vec<RoomItem>) {
        let _ = tokio::fs::create_dir_all(&self.data_dir).await;
        let defaults = AppSettings::default();

        let settings = if self.settings_path.exists() {
            match tokio::fs::read_to_string(&self.settings_path).await {
                Ok(raw) => serde_json::from_str::<AppSettings>(&raw).unwrap_or(defaults),
                Err(_) => defaults,
            }
        } else {
            let _ = self.atomic_write_json(&self.settings_path, &defaults).await;
            defaults
        };

        let rooms = if self.rooms_path.exists() {
            match tokio::fs::read_to_string(&self.rooms_path).await {
                Ok(raw) => serde_json::from_str::<Vec<PersistedRoom>>(&raw)
                    .unwrap_or_default()
                    .into_iter()
                    .map(|item| RoomItem {
                        id: item.id,
                        room_id: item.room_id,
                        raw_input: item.raw_input,
                        anchor_name: item.anchor_name,
                        avatar_url: item.avatar_url,
                        bio: item.bio,
                        auto_monitor: item.auto_monitor,
                        output_folder: item.output_folder,
                        status: RoomStatus::Idle,
                        last_error: None,
                        current_file: None,
                        duration_sec: 0,
                        file_size_bytes: 0,
                        started_at: None,
                        last_checked_at: None,
                    })
                    .collect(),
                Err(_) => Vec::new(),
            }
        } else {
            Vec::new()
        };

        (settings, rooms)
    }

    pub async fn save_settings(&self, settings: &AppSettings) -> Result<(), String> {
        self.atomic_write_json(&self.settings_path, settings).await
    }

    pub async fn save_rooms(&self, rooms: &[RoomItem]) -> Result<(), String> {
        let payload: Vec<PersistedRoom> = rooms
            .iter()
            .map(|r| PersistedRoom {
                id: r.id.clone(),
                room_id: r.room_id.clone(),
                raw_input: r.raw_input.clone(),
                anchor_name: r.anchor_name.clone(),
                avatar_url: r.avatar_url.clone(),
                bio: r.bio.clone(),
                auto_monitor: r.auto_monitor,
                output_folder: r.output_folder.clone(),
            })
            .collect();
        self.atomic_write_json(&self.rooms_path, &payload).await
    }

    pub async fn load_rename_history(&self) -> Vec<RenameHistoryEntry> {
        if !self.rename_history_path.exists() {
            return Vec::new();
        }
        match tokio::fs::read_to_string(&self.rename_history_path).await {
            Ok(raw) => serde_json::from_str::<Vec<RenameHistoryEntry>>(&raw).unwrap_or_default(),
            Err(_) => Vec::new(),
        }
    }

    pub async fn append_rename_history(&self, entry: RenameHistoryEntry) {
        let mut history = self.load_rename_history().await;
        history.push(entry);
        if history.len() > 1000 {
            let drain_count = history.len() - 1000;
            history.drain(0..drain_count);
        }
        let _ = self
            .atomic_write_json(&self.rename_history_path, &history)
            .await;
    }

    pub async fn append_log_line(&self, line: &str) {
        let _ = tokio::fs::create_dir_all(&self.logs_dir).await;
        if let Ok(meta) = tokio::fs::metadata(&self.log_file_path).await {
            if meta.len() >= MAX_LOG_BYTES {
                let rotated = self.logs_dir.join("app.log.1");
                let _ = tokio::fs::remove_file(&rotated).await;
                let _ = tokio::fs::rename(&self.log_file_path, &rotated).await;
            }
        }
        if let Ok(mut file) = tokio::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.log_file_path)
            .await
        {
            let _ = file.write_all(format!("{line}\n").as_bytes()).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn persists_and_reloads_settings_and_rooms() {
        let tmp = std::env::temp_dir().join(format!("langlive-store-test-{}", Uuid::new_v4()));
        let store = AppStore::with_base_dir(tmp.clone());

        let (mut settings, rooms) = store.init().await;
        assert!(rooms.is_empty());
        assert_eq!(settings.theme, "dark-sunset");

        settings.theme = "dracula".to_string();
        store.save_settings(&settings).await.unwrap();

        let (reloaded, _) = store.init().await;
        assert_eq!(reloaded.theme, "dracula");

        let _ = tokio::fs::remove_dir_all(&tmp).await;
    }
}
