use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum VideoFormat {
    TS,
    MP4,
    FLV,
    MKV,
    MP3,
    M4A,
}

impl Default for VideoFormat {
    fn default() -> Self {
        Self::TS
    }
}

impl VideoFormat {
    pub fn extension(self) -> &'static str {
        match self {
            Self::TS => "ts",
            Self::MP4 => "mp4",
            Self::FLV => "flv",
            Self::MKV => "mkv",
            Self::MP3 => "mp3",
            Self::M4A => "m4a",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::TS => "TS",
            Self::MP4 => "MP4",
            Self::FLV => "FLV",
            Self::MKV => "MKV",
            Self::MP3 => "MP3",
            Self::M4A => "M4A",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RoomStatus {
    Idle,
    Checking,
    Offline,
    Recording,
    Remuxing,
    Error,
}

impl Default for RoomStatus {
    fn default() -> Self {
        Self::Idle
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomItem {
    pub id: String,
    pub room_id: String,
    pub raw_input: String,
    pub anchor_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bio: Option<String>,
    pub auto_monitor: bool,
    pub status: RoomStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_folder: Option<String>,
    pub duration_sec: u64,
    pub file_size_bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_checked_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveInfoResult {
    pub room_id: String,
    pub anchor_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bio: Option<String>,
    pub is_live: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub flv_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub m3u8_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub record_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchAnchorResult {
    pub room_id: String,
    pub anchor_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bio: Option<String>,
    pub is_live: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fans_count: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WebhookType {
    Discord,
    Telegram,
    Custom,
}

impl Default for WebhookType {
    fn default() -> Self {
        Self::Discord
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WebhookConfig {
    pub enabled: bool,
    #[serde(rename = "type")]
    pub webhook_type: WebhookType,
    pub url: String,
    pub telegram_bot_token: String,
    pub telegram_chat_id: String,
}

impl Default for WebhookConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            webhook_type: WebhookType::Discord,
            url: String::new(),
            telegram_bot_token: String::new(),
            telegram_chat_id: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub theme: String,
    pub output_dir: String,
    pub format: VideoFormat,
    pub auto_remux_to_mp4: bool,
    pub delete_ts_after_remux: bool,
    pub segment_enabled: bool,
    pub segment_seconds: u64,
    pub min_disk_space_gb: f64,
    pub poll_interval_sec: u64,
    pub ffmpeg_path: String,
    pub proxy_url: String,
    pub cookie: String,
    pub desktop_notify: bool,
    pub webhook: WebhookConfig,
    pub minimize_to_tray: bool,
    pub launch_at_login: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        let default_output = dirs::video_dir()
            .unwrap_or_else(|| dirs::home_dir().unwrap_or_default().join("Videos"))
            .join("LangLive VOD")
            .to_string_lossy()
            .to_string();

        Self {
            theme: "dark-sunset".to_string(),
            output_dir: default_output,
            format: VideoFormat::TS,
            auto_remux_to_mp4: true,
            delete_ts_after_remux: true,
            segment_enabled: false,
            segment_seconds: 1800,
            min_disk_space_gb: 2.0,
            poll_interval_sec: 30,
            ffmpeg_path: String::new(),
            proxy_url: String::new(),
            cookie: String::new(),
            desktop_notify: true,
            webhook: WebhookConfig::default(),
            minimize_to_tray: true,
            launch_at_login: false,
        }
    }
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct WebhookConfigPatch {
    pub enabled: Option<bool>,
    #[serde(rename = "type")]
    pub webhook_type: Option<WebhookType>,
    pub url: Option<String>,
    pub telegram_bot_token: Option<String>,
    pub telegram_chat_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettingsPatch {
    pub theme: Option<String>,
    pub output_dir: Option<String>,
    pub format: Option<VideoFormat>,
    pub auto_remux_to_mp4: Option<bool>,
    pub delete_ts_after_remux: Option<bool>,
    pub segment_enabled: Option<bool>,
    pub segment_seconds: Option<u64>,
    pub min_disk_space_gb: Option<f64>,
    pub poll_interval_sec: Option<u64>,
    pub ffmpeg_path: Option<String>,
    pub proxy_url: Option<String>,
    pub cookie: Option<String>,
    pub desktop_notify: Option<bool>,
    pub webhook: Option<WebhookConfigPatch>,
    pub minimize_to_tray: Option<bool>,
    pub launch_at_login: Option<bool>,
}

impl AppSettings {
    pub fn apply_patch(&mut self, patch: AppSettingsPatch) {
        if let Some(v) = patch.theme {
            self.theme = v;
        }
        if let Some(v) = patch.output_dir {
            self.output_dir = v;
        }
        if let Some(v) = patch.format {
            self.format = v;
        }
        if let Some(v) = patch.auto_remux_to_mp4 {
            self.auto_remux_to_mp4 = v;
        }
        if let Some(v) = patch.delete_ts_after_remux {
            self.delete_ts_after_remux = v;
        }
        if let Some(v) = patch.segment_enabled {
            self.segment_enabled = v;
        }
        if let Some(v) = patch.segment_seconds {
            self.segment_seconds = v;
        }
        if let Some(v) = patch.min_disk_space_gb {
            self.min_disk_space_gb = v;
        }
        if let Some(v) = patch.poll_interval_sec {
            self.poll_interval_sec = v;
        }
        if let Some(v) = patch.ffmpeg_path {
            self.ffmpeg_path = v;
        }
        if let Some(v) = patch.proxy_url {
            self.proxy_url = v;
        }
        if let Some(v) = patch.cookie {
            self.cookie = v;
        }
        if let Some(v) = patch.desktop_notify {
            self.desktop_notify = v;
        }
        if let Some(w) = patch.webhook {
            if let Some(v) = w.enabled {
                self.webhook.enabled = v;
            }
            if let Some(v) = w.webhook_type {
                self.webhook.webhook_type = v;
            }
            if let Some(v) = w.url {
                self.webhook.url = v;
            }
            if let Some(v) = w.telegram_bot_token {
                self.webhook.telegram_bot_token = v;
            }
            if let Some(v) = w.telegram_chat_id {
                self.webhook.telegram_chat_id = v;
            }
        }
        if let Some(v) = patch.minimize_to_tray {
            self.minimize_to_tray = v;
        }
        if let Some(v) = patch.launch_at_login {
            self.launch_at_login = v;
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LogLevel {
    Info,
    Warn,
    Error,
}

impl LogLevel {
    pub fn as_upper(self) -> &'static str {
        match self {
            Self::Info => "INFO",
            Self::Warn => "WARN",
            Self::Error => "ERROR",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LogScope {
    Monitor,
    Ffmpeg,
    Notify,
    System,
}

impl LogScope {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Monitor => "monitor",
            Self::Ffmpeg => "ffmpeg",
            Self::Notify => "notify",
            Self::System => "system",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub id: String,
    pub timestamp: i64,
    pub level: LogLevel,
    pub scope: LogScope,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub room_id: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemHealth {
    pub ffmpeg_available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ffmpeg_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ffmpeg_error: Option<String>,
    pub free_disk_gb: f64,
    pub disk_warning: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebhookTestResult {
    pub ok: bool,
    pub detail: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FolderMatchType {
    ExactName,
    NameWithId,
    RoomId,
    FuzzyName,
    OnlineSearch,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderMatchItem {
    pub folder_name: String,
    pub folder_path: String,
    pub room_id: String,
    pub anchor_name: String,
    pub match_type: FolderMatchType,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSyncResult {
    pub scanned_dir: String,
    pub total_folders: usize,
    pub matched: Vec<FolderMatchItem>,
    pub added: Vec<FolderMatchItem>,
    pub unmatched_folders: Vec<String>,
}
