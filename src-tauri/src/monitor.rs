use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex as StdMutex, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::Utc;
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, Notify, RwLock};
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::autolaunch::{apply_launch_at_login, get_launch_at_login_status, sync_on_startup};
use crate::disk::{get_free_disk_space_gb, is_disk_space_sufficient};
use crate::ffmpeg::{
    check_ffmpeg, remux_ts_to_mp4, sanitize_file_name, start_ffmpeg_recording, RecordingHandle,
    StartRecordingOptions,
};
use crate::folder_matcher::{
    extract_search_keywords, pick_best_search_candidate, resolve_anchor_output_folder,
    scan_and_match_folders, FolderRenameHint, RoomRef,
};
use crate::langlive::{
    fetch_langlive_info, parse_langlive_room_id, search_langlive_anchors, FetchLangLiveOptions,
};
use crate::notifier::{dispatch_notification, send_webhook};
use crate::store::{AppStore, RenameHistoryEntry};
use crate::types::{
    AppSettings, AppSettingsPatch, FolderMatchItem, FolderMatchType, FolderSyncResult, LogEntry,
    LogLevel, LogScope, RoomItem, RoomStatus, SearchAnchorResult, SystemHealth, WebhookTestResult,
};
use crate::webhook::NotifyEvent;

const MAX_LOGS: usize = 500;

pub const EVENT_ROOMS_UPDATED: &str = "event:roomsUpdated";
pub const EVENT_LOG_APPENDED: &str = "event:logAppended";
pub const EVENT_HEALTH_UPDATED: &str = "event:healthUpdated";

fn now_millis() -> i64 {
    Utc::now().timestamp_millis()
}

pub struct MonitorManager {
    app: AppHandle,
    store: Arc<AppStore>,
    settings: RwLock<AppSettings>,
    rooms: RwLock<Vec<RoomItem>>,
    logs: RwLock<VecDeque<LogEntry>>,
    health: RwLock<SystemHealth>,
    active_handles: Mutex<HashMap<String, Arc<RecordingHandle>>>,
    /// 錄製結束後的收尾工作（含轉檔）。以同步鎖登記，確保 `RecordingHandle::stop()` 返回前已在清單內。
    pending_remux: StdMutex<Vec<JoinHandle<()>>>,
    /// 啟動錄製與結束程式互斥，避免結束途中又冒出未受管理的 FFmpeg。
    start_gate: Mutex<()>,
    shutdown_done: Mutex<bool>,
    poll_in_flight: AtomicBool,
    paused_all: AtomicBool,
    shutting_down: AtomicBool,
    poll_wake: Notify,
}

impl MonitorManager {
    pub async fn create(app: AppHandle) -> Arc<Self> {
        let store = Arc::new(AppStore::new());
        let (mut settings, rooms) = store.init().await;
        let autolaunch_sync = sync_on_startup();
        settings.launch_at_login = get_launch_at_login_status();

        let manager = Arc::new(Self {
            app,
            store,
            settings: RwLock::new(settings),
            rooms: RwLock::new(rooms),
            logs: RwLock::new(VecDeque::with_capacity(MAX_LOGS)),
            health: RwLock::new(SystemHealth::default()),
            active_handles: Mutex::new(HashMap::new()),
            pending_remux: StdMutex::new(Vec::new()),
            start_gate: Mutex::new(()),
            shutdown_done: Mutex::new(false),
            poll_in_flight: AtomicBool::new(false),
            paused_all: AtomicBool::new(false),
            shutting_down: AtomicBool::new(false),
            poll_wake: Notify::new(),
        });
        if let Err(err) = autolaunch_sync {
            manager
                .log(
                    LogLevel::Warn,
                    LogScope::System,
                    &format!("更新開機自啟動設定失敗：{err}"),
                    None,
                )
                .await;
        }
        manager
    }

    pub async fn start(self: &Arc<Self>) {
        self.refresh_health().await;
        let output_dir = self.settings.read().await.output_dir.clone();
        let _ = self.sync_folders(Some(output_dir), true, false).await;

        self.log(LogLevel::Info, LogScope::System, "浪Live 錄製服務已啟動", None)
            .await;

        // Polling loop
        let mgr_poll = Arc::clone(self);
        tokio::spawn(async move {
            mgr_poll.poll_cycle().await;
            loop {
                if mgr_poll.shutting_down.load(Ordering::SeqCst) {
                    break;
                }
                let sec = mgr_poll.settings.read().await.poll_interval_sec.max(10);
                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_secs(sec)) => {}
                    _ = mgr_poll.poll_wake.notified() => {}
                }
                if mgr_poll.shutting_down.load(Ordering::SeqCst) {
                    break;
                }
                mgr_poll.poll_cycle().await;
            }
        });

        // Disk guard loop (every 30s)
        let mgr_disk = Arc::clone(self);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(30)).await;
                if mgr_disk.shutting_down.load(Ordering::SeqCst) {
                    break;
                }
                mgr_disk.refresh_health().await;
                mgr_disk.enforce_disk_guard().await;
            }
        });
    }

    /// 停止所有錄製並等待轉檔完成。重複呼叫時，後到者會等待前者完成才返回。
    pub async fn shutdown(&self) {
        self.shutting_down.store(true, Ordering::SeqCst);
        self.poll_wake.notify_waiters();

        let mut done = self.shutdown_done.lock().await;
        if *done {
            return;
        }

        // 等待啟動到一半的錄製完成登記；之後的啟動會因 shutting_down 而放棄。
        drop(self.start_gate.lock().await);

        let handles: Vec<Arc<RecordingHandle>> = {
            let mut guard = self.active_handles.lock().await;
            guard.drain().map(|(_, h)| h).collect()
        };
        let stops: Vec<JoinHandle<()>> = handles
            .into_iter()
            .map(|handle| tokio::spawn(async move { handle.stop().await }))
            .collect();
        for stop in stops {
            let _ = stop.await;
        }

        let remux_tasks = std::mem::take(
            &mut *self
                .pending_remux
                .lock()
                .unwrap_or_else(PoisonError::into_inner),
        );
        for task in remux_tasks {
            let _ = task.await;
        }
        *done = true;
    }

    fn track_remux(&self, task: JoinHandle<()>) {
        let mut pending = self
            .pending_remux
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        pending.retain(|t| !t.is_finished());
        pending.push(task);
    }

    pub async fn toggle_pause_all(self: &Arc<Self>) -> bool {
        let next = !self.paused_all.load(Ordering::SeqCst);
        self.paused_all.store(next, Ordering::SeqCst);
        self.log(
            LogLevel::Info,
            LogScope::Monitor,
            if next {
                "已暫停全部自動監控"
            } else {
                "已恢復全部自動監控"
            },
            None,
        )
        .await;
        if !next {
            self.poll_wake.notify_waiters();
        }
        next
    }

    pub async fn get_rooms(&self) -> Vec<RoomItem> {
        self.rooms.read().await.clone()
    }

    pub async fn get_settings(&self) -> AppSettings {
        let mut s = self.settings.read().await.clone();
        s.launch_at_login = get_launch_at_login_status();
        s
    }

    pub async fn get_logs(&self) -> Vec<LogEntry> {
        self.logs.read().await.iter().cloned().collect()
    }

    pub async fn clear_logs(&self) {
        self.logs.write().await.clear();
    }

    pub async fn get_health(&self) -> SystemHealth {
        self.refresh_health().await;
        self.health.read().await.clone()
    }

    pub async fn update_settings(
        self: &Arc<Self>,
        patch: AppSettingsPatch,
    ) -> Result<AppSettings, String> {
        let launch_patch = patch.launch_at_login;
        let output_dir_patched = patch.output_dir.is_some();

        let (prev_poll, prev_output, updated) = {
            let mut guard = self.settings.write().await;
            let prev_poll = guard.poll_interval_sec;
            let prev_output = guard.output_dir.clone();
            guard.apply_patch(patch);
            (prev_poll, prev_output, guard.clone())
        };

        if let Some(enabled) = launch_patch {
            if let Err(err) = apply_launch_at_login(enabled) {
                self.log(
                    LogLevel::Warn,
                    LogScope::System,
                    &format!("開機自啟動設定失敗：{err}"),
                    None,
                )
                .await;
            }
        }

        let mut final_settings = updated;
        final_settings.launch_at_login = get_launch_at_login_status();
        {
            let mut guard = self.settings.write().await;
            *guard = final_settings.clone();
        }
        self.store.save_settings(&final_settings).await?;

        if final_settings.poll_interval_sec != prev_poll {
            self.poll_wake.notify_waiters();
        }
        if output_dir_patched && final_settings.output_dir != prev_output {
            let _ = self
                .sync_folders(Some(final_settings.output_dir.clone()), true, false)
                .await;
        }
        self.refresh_health().await;
        self.log(LogLevel::Info, LogScope::System, "系統設定已儲存", None)
            .await;

        Ok(final_settings)
    }

    pub async fn test_webhook(&self) -> WebhookTestResult {
        let webhook = self.settings.read().await.webhook.clone();
        send_webhook(
            &webhook,
            &NotifyEvent {
                event: "test",
                title: "落日錄播 · LangLive VOD 測試通知".to_string(),
                message: "這是一則來自 落日錄播 的 Webhook 連線測試訊息。".to_string(),
                room_id: None,
                anchor_name: None,
                timestamp: Some(now_millis()),
            },
        )
        .await
    }

    pub async fn search_anchors(&self, keyword: &str) -> Result<Vec<SearchAnchorResult>, String> {
        let opts = self.fetch_options().await;
        search_langlive_anchors(keyword, &opts).await
    }

    pub async fn add_room(self: &Arc<Self>, input: &str) -> Result<RoomItem, String> {
        let room_id = parse_langlive_room_id(input)?;
        {
            let rooms = self.rooms.read().await;
            if let Some(existing) = rooms.iter().find(|r| r.room_id == room_id) {
                return Err(format!(
                    "房間 {room_id}（{}）已在監控清單中",
                    existing.anchor_name
                ));
            }
        }

        let opts = self.fetch_options().await;
        let mut anchor_name = format!("主播_{room_id}");
        let mut avatar_url = None;
        let mut bio = None;
        let mut initial_status = RoomStatus::Idle;
        let mut last_error = None;

        match fetch_langlive_info(&room_id, &opts).await {
            Ok(info) => {
                anchor_name = info.anchor_name;
                avatar_url = info.avatar_url;
                bio = info.bio;
                initial_status = if info.is_live {
                    RoomStatus::Idle
                } else {
                    RoomStatus::Offline
                };
            }
            Err(err) => {
                self.log(
                    LogLevel::Warn,
                    LogScope::Monitor,
                    &format!("加入房間 {room_id} 時查詢失敗：{err}"),
                    Some(room_id.clone()),
                )
                .await;
                last_error = Some(err);
            }
        }

        let room = RoomItem {
            id: Uuid::new_v4().to_string(),
            room_id: room_id.clone(),
            raw_input: input.trim().to_string(),
            anchor_name: anchor_name.clone(),
            avatar_url,
            bio,
            auto_monitor: true,
            status: initial_status,
            last_error,
            current_file: None,
            output_folder: None,
            duration_sec: 0,
            file_size_bytes: 0,
            started_at: None,
            last_checked_at: Some(now_millis()),
        };

        {
            let mut rooms = self.rooms.write().await;
            rooms.insert(0, room.clone());
            self.store.save_rooms(&rooms).await?;
        }
        self.emit_rooms().await;
        self.log(
            LogLevel::Info,
            LogScope::Monitor,
            &format!("已新增主播 {anchor_name}（房間 {room_id}）"),
            Some(room_id),
        )
        .await;

        let mgr = Arc::clone(self);
        let id = room.id.clone();
        tokio::spawn(async move {
            mgr.check_and_record_room(&id, false).await;
        });

        Ok(room)
    }

    pub async fn remove_room(self: &Arc<Self>, id: &str) -> Result<(), String> {
        let maybe_room = {
            let rooms = self.rooms.read().await;
            rooms.iter().find(|r| r.id == id).cloned()
        };
        let Some(room) = maybe_room else {
            return Ok(());
        };

        let _ = self.stop_record(id).await;
        {
            let mut rooms = self.rooms.write().await;
            rooms.retain(|r| r.id != id);
            self.store.save_rooms(&rooms).await?;
        }
        self.emit_rooms().await;
        self.log(
            LogLevel::Info,
            LogScope::Monitor,
            &format!("已移除主播 {}（房間 {}）", room.anchor_name, room.room_id),
            Some(room.room_id),
        )
        .await;
        Ok(())
    }

    pub async fn toggle_monitor(
        self: &Arc<Self>,
        id: &str,
        enabled: bool,
    ) -> Result<RoomItem, String> {
        let updated = {
            let mut rooms = self.rooms.write().await;
            let room = rooms
                .iter_mut()
                .find(|r| r.id == id)
                .ok_or_else(|| "找不到指定的主播項目".to_string())?;
            room.auto_monitor = enabled;
            let copy = room.clone();
            self.store.save_rooms(&rooms).await?;
            copy
        };

        self.emit_rooms().await;
        self.log(
            LogLevel::Info,
            LogScope::Monitor,
            &format!(
                "{}（{}）已{}自動監控",
                updated.anchor_name,
                updated.room_id,
                if enabled { "開啟" } else { "關閉" }
            ),
            Some(updated.room_id.clone()),
        )
        .await;

        if enabled {
            let mgr = Arc::clone(self);
            let id_owned = id.to_string();
            tokio::spawn(async move {
                mgr.check_and_record_room(&id_owned, false).await;
            });
        }

        Ok(updated)
    }

    pub async fn start_manual_record(self: &Arc<Self>, id: &str) -> Result<RoomItem, String> {
        {
            let rooms = self.rooms.read().await;
            if !rooms.iter().any(|r| r.id == id) {
                return Err("找不到指定的主播項目".to_string());
            }
        }
        self.check_and_record_room(id, true).await;
        let rooms = self.rooms.read().await;
        rooms
            .iter()
            .find(|r| r.id == id)
            .cloned()
            .ok_or_else(|| "找不到指定的主播項目".to_string())
    }

    pub async fn stop_record(&self, id: &str) -> Result<RoomItem, String> {
        let room_meta = {
            let rooms = self.rooms.read().await;
            rooms
                .iter()
                .find(|r| r.id == id)
                .cloned()
                .ok_or_else(|| "找不到指定的主播項目".to_string())?
        };

        let handle = { self.active_handles.lock().await.remove(id) };
        if let Some(h) = handle {
            self.log(
                LogLevel::Info,
                LogScope::Ffmpeg,
                &format!(
                    "正在停止錄製 {}（{}）",
                    room_meta.anchor_name, room_meta.room_id
                ),
                Some(room_meta.room_id.clone()),
            )
            .await;
            h.stop().await;
        }

        let updated = {
            let mut rooms = self.rooms.write().await;
            let room = rooms
                .iter_mut()
                .find(|r| r.id == id)
                .ok_or_else(|| "找不到指定的主播項目".to_string())?;
            if room.status == RoomStatus::Recording {
                room.status = RoomStatus::Idle;
            }
            room.clone()
        };
        self.emit_rooms().await;
        Ok(updated)
    }

    async fn rename_folder_to_latest_anchor_name(&self, room: &mut RoomItem) -> bool {
        let Some(old_folder_path) = room.output_folder.clone() else {
            return false;
        };
        if self.active_handles.lock().await.contains_key(&room.id)
            || room.status == RoomStatus::Recording
            || room.status == RoomStatus::Remuxing
            || !Path::new(&old_folder_path).exists()
        {
            return false;
        }

        let old_path = Path::new(&old_folder_path);
        let Some(old_folder_name) = old_path.file_name().and_then(|n| n.to_str()) else {
            return false;
        };
        let desired_folder_name = sanitize_file_name(&room.anchor_name);
        if desired_folder_name.is_empty() || desired_folder_name == old_folder_name {
            return false;
        }
        let Some(parent) = old_path.parent() else {
            return false;
        };
        let new_path = parent.join(&desired_folder_name);
        if new_path.exists() {
            return false;
        }

        if tokio::fs::rename(old_path, &new_path).await.is_ok() {
            let new_path_str = new_path.to_string_lossy().to_string();
            room.output_folder = Some(new_path_str.clone());
            self.store
                .append_rename_history(RenameHistoryEntry {
                    room_id: room.room_id.clone(),
                    old_folder_name: old_folder_name.to_string(),
                    new_folder_name: desired_folder_name,
                    old_folder_path,
                    new_folder_path: new_path_str,
                    renamed_at: now_millis(),
                })
                .await;
            return true;
        }

        false
    }

    pub async fn sync_folders(
        self: &Arc<Self>,
        target_dir: Option<String>,
        silent_if_empty: bool,
        auto_discover: bool,
    ) -> FolderSyncResult {
        let scan_dir = target_dir
            .filter(|d| !d.trim().is_empty())
            .unwrap_or_else(|| {
                // fallback handled below
                String::new()
            });
        let scan_dir = if scan_dir.is_empty() {
            self.settings.read().await.output_dir.trim().to_string()
        } else {
            scan_dir.trim().to_string()
        };

        let rename_history: Vec<FolderRenameHint> = self
            .store
            .load_rename_history()
            .await
            .into_iter()
            .map(|h| FolderRenameHint {
                room_id: h.room_id,
                old_folder_name: h.old_folder_name,
                new_folder_name: h.new_folder_name,
            })
            .collect();

        let room_refs: Vec<RoomRef> = self
            .rooms
            .read()
            .await
            .iter()
            .map(|r| RoomRef {
                room_id: r.room_id.clone(),
                anchor_name: r.anchor_name.clone(),
            })
            .collect();

        let mut result = scan_and_match_folders(&scan_dir, &room_refs, &rename_history).await;
        let mut changed = false;

        {
            let mut rooms = self.rooms.write().await;
            for item in &mut result.matched {
                if let Some(room) = rooms.iter_mut().find(|r| r.room_id == item.room_id) {
                    if room.output_folder.as_deref() != Some(item.folder_path.as_str()) {
                        room.output_folder = Some(item.folder_path.clone());
                        changed = true;
                    }
                    if self.rename_folder_to_latest_anchor_name(room).await {
                        if let Some(new_path) = room.output_folder.clone() {
                            item.folder_name = Path::new(&new_path)
                                .file_name()
                                .and_then(|n| n.to_str())
                                .unwrap_or(&item.folder_name)
                                .to_string();
                            item.folder_path = new_path;
                        }
                        changed = true;
                    }
                }
            }
        }

        if auto_discover && !result.unmatched_folders.is_empty() {
            let opts = self.fetch_options().await;
            let mut still_unmatched = Vec::new();
            let mut newly_added_ids = Vec::new();

            for folder_name in result.unmatched_folders.clone() {
                let folder_path = Path::new(&scan_dir)
                    .join(&folder_name)
                    .to_string_lossy()
                    .to_string();

                let mut best: Option<SearchAnchorResult> = None;
                for kw in extract_search_keywords(&folder_name) {
                    if let Ok(hits) = search_langlive_anchors(&kw, &opts).await {
                        if !hits.is_empty() {
                            if let Some(cand) = pick_best_search_candidate(&folder_name, &hits) {
                                best = Some(cand);
                                break;
                            }
                        }
                    }
                }

                let Some(best_cand) = best else {
                    still_unmatched.push(folder_name);
                    continue;
                };

                let mut rooms = self.rooms.write().await;
                if let Some(existing) = rooms.iter_mut().find(|r| r.room_id == best_cand.room_id) {
                    if existing.output_folder.as_deref() != Some(folder_path.as_str()) {
                        existing.output_folder = Some(folder_path.clone());
                        changed = true;
                    }
                    let renamed = self.rename_folder_to_latest_anchor_name(existing).await;
                    if renamed {
                        changed = true;
                    }
                    let final_path = existing.output_folder.clone().unwrap_or(folder_path);
                    let final_name = Path::new(&final_path)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or(&folder_name)
                        .to_string();
                    result.matched.push(FolderMatchItem {
                        folder_name: final_name,
                        folder_path: final_path,
                        room_id: existing.room_id.clone(),
                        anchor_name: existing.anchor_name.clone(),
                        match_type: FolderMatchType::OnlineSearch,
                    });
                    continue;
                }

                let mut new_room = RoomItem {
                    id: Uuid::new_v4().to_string(),
                    room_id: best_cand.room_id.clone(),
                    raw_input: format!("https://www.lang.live/main/{}", best_cand.room_id),
                    anchor_name: best_cand.anchor_name.clone(),
                    avatar_url: best_cand.avatar_url.clone(),
                    bio: best_cand.bio.clone(),
                    auto_monitor: true,
                    output_folder: Some(folder_path.clone()),
                    status: if best_cand.is_live {
                        RoomStatus::Idle
                    } else {
                        RoomStatus::Offline
                    },
                    last_error: None,
                    current_file: None,
                    duration_sec: 0,
                    file_size_bytes: 0,
                    started_at: None,
                    last_checked_at: Some(now_millis()),
                };

                self.rename_folder_to_latest_anchor_name(&mut new_room).await;
                let final_path = new_room.output_folder.clone().unwrap_or(folder_path);
                let final_name = Path::new(&final_path)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(&folder_name)
                    .to_string();

                newly_added_ids.push(new_room.id.clone());
                result.added.push(FolderMatchItem {
                    folder_name: final_name,
                    folder_path: final_path,
                    room_id: new_room.room_id.clone(),
                    anchor_name: new_room.anchor_name.clone(),
                    match_type: FolderMatchType::OnlineSearch,
                });
                rooms.push(new_room);
                changed = true;
            }

            result.unmatched_folders = still_unmatched;

            for id in newly_added_ids {
                let mgr = Arc::clone(self);
                tokio::spawn(async move {
                    mgr.check_and_record_room(&id, false).await;
                });
            }
        }

        if changed {
            let rooms = self.rooms.read().await;
            let _ = self.store.save_rooms(&rooms).await;
            drop(rooms);
            self.emit_rooms().await;
        }

        if !silent_if_empty || !result.matched.is_empty() || !result.added.is_empty() {
            self.log(
                LogLevel::Info,
                LogScope::System,
                &format!(
                    "已掃描資料夾「{scan_dir}」：共 {} 個子資料夾，對應 {} 位既有主播，自動搜尋加入 {} 位新主播",
                    result.total_folders,
                    result.matched.len(),
                    result.added.len()
                ),
                None,
            )
            .await;
        }

        result
    }

    async fn poll_cycle(self: &Arc<Self>) {
        if self.paused_all.load(Ordering::SeqCst)
            || self.shutting_down.load(Ordering::SeqCst)
            || self.poll_in_flight.swap(true, Ordering::SeqCst)
        {
            return;
        }

        let target_ids: Vec<String> = {
            let rooms = self.rooms.read().await;
            let active = self.active_handles.lock().await;
            rooms
                .iter()
                .filter(|r| {
                    r.auto_monitor
                        && !active.contains_key(&r.id)
                        && r.status != RoomStatus::Recording
                        && r.status != RoomStatus::Remuxing
                })
                .map(|r| r.id.clone())
                .collect()
        };

        for id in target_ids {
            if self.shutting_down.load(Ordering::SeqCst) || self.paused_all.load(Ordering::SeqCst) {
                break;
            }
            self.check_and_record_room(&id, false).await;
        }

        self.poll_in_flight.store(false, Ordering::SeqCst);
    }

    async fn check_and_record_room(self: &Arc<Self>, id: &str, is_manual: bool) {
        let room_snapshot = {
            let rooms = self.rooms.read().await;
            let Some(r) = rooms.iter().find(|r| r.id == id) else {
                return;
            };
            if r.status == RoomStatus::Recording || r.status == RoomStatus::Remuxing {
                return;
            }
            r.clone()
        };

        if self.active_handles.lock().await.contains_key(id) {
            return;
        }

        self.refresh_health().await;
        let health = self.health.read().await.clone();
        if !health.ffmpeg_available {
            let err_msg = health.ffmpeg_error.unwrap_or_else(|| {
                "系統找不到 FFmpeg，請先安裝並加入 PATH 或於設定頁指定路徑".to_string()
            });
            {
                let mut rooms = self.rooms.write().await;
                if let Some(r) = rooms.iter_mut().find(|r| r.id == id) {
                    r.status = RoomStatus::Error;
                    r.last_error = Some(err_msg.clone());
                }
            }
            self.emit_rooms().await;
            self.log(
                LogLevel::Error,
                LogScope::Ffmpeg,
                &err_msg,
                Some(room_snapshot.room_id),
            )
            .await;
            return;
        }

        if health.disk_warning {
            let min_gb = self.settings.read().await.min_disk_space_gb;
            let msg = format!(
                "磁碟剩餘空間不足（目前 {} GB，低於保護閾值 {} GB），已略過錄製",
                health.free_disk_gb, min_gb
            );
            {
                let mut rooms = self.rooms.write().await;
                if let Some(r) = rooms.iter_mut().find(|r| r.id == id) {
                    r.status = RoomStatus::Error;
                    r.last_error = Some(msg.clone());
                }
            }
            self.emit_rooms().await;
            self.log(
                LogLevel::Warn,
                LogScope::System,
                &msg,
                Some(room_snapshot.room_id),
            )
            .await;
            return;
        }

        {
            let mut rooms = self.rooms.write().await;
            if let Some(r) = rooms.iter_mut().find(|r| r.id == id) {
                r.status = RoomStatus::Checking;
                r.last_error = None;
            }
        }
        self.emit_rooms().await;

        let opts = self.fetch_options().await;
        match fetch_langlive_info(&room_snapshot.room_id, &opts).await {
            Ok(info) => {
                let mut profile_changed = false;
                let updated_room = {
                    let mut rooms = self.rooms.write().await;
                    let Some(r) = rooms.iter_mut().find(|r| r.id == id) else {
                        return;
                    };
                    r.last_checked_at = Some(now_millis());
                    if !info.anchor_name.is_empty() && info.anchor_name != r.anchor_name {
                        r.anchor_name = info.anchor_name.clone();
                        profile_changed = true;
                    }
                    if info.avatar_url.is_some() && info.avatar_url != r.avatar_url {
                        r.avatar_url = info.avatar_url.clone();
                        profile_changed = true;
                    }
                    if info.bio.is_some() && info.bio != r.bio {
                        r.bio = info.bio.clone();
                        profile_changed = true;
                    }
                    if self.rename_folder_to_latest_anchor_name(r).await {
                        profile_changed = true;
                    }
                    r.clone()
                };

                if profile_changed {
                    let rooms = self.rooms.read().await;
                    let _ = self.store.save_rooms(&rooms).await;
                }

                if !info.is_live || info.record_url.is_none() {
                    {
                        let mut rooms = self.rooms.write().await;
                        if let Some(r) = rooms.iter_mut().find(|r| r.id == id) {
                            r.status = RoomStatus::Offline;
                            r.duration_sec = 0;
                            r.file_size_bytes = 0;
                        }
                    }
                    self.emit_rooms().await;
                    if is_manual {
                        self.log(
                            LogLevel::Info,
                            LogScope::Monitor,
                            &format!(
                                "{}（{}）目前尚未開播",
                                updated_room.anchor_name, updated_room.room_id
                            ),
                            Some(updated_room.room_id),
                        )
                        .await;
                    }
                    return;
                }

                if let Some(stream_url) = info.record_url {
                    self.begin_recording(updated_room, stream_url).await;
                }
            }
            Err(err) => {
                {
                    let mut rooms = self.rooms.write().await;
                    if let Some(r) = rooms.iter_mut().find(|r| r.id == id) {
                        r.status = RoomStatus::Error;
                        r.last_error = Some(err.clone());
                        r.last_checked_at = Some(now_millis());
                    }
                }
                self.emit_rooms().await;
                self.log(
                    LogLevel::Error,
                    LogScope::Monitor,
                    &format!(
                        "檢查 {}（{}）失敗：{err}",
                        room_snapshot.anchor_name, room_snapshot.room_id
                    ),
                    Some(room_snapshot.room_id),
                )
                .await;
            }
        }
    }

    async fn begin_recording(self: &Arc<Self>, room: RoomItem, stream_url: String) {
        let settings = self.settings.read().await.clone();
        let format = settings.format;
        let auto_remux = settings.auto_remux_to_mp4 && matches!(format, crate::types::VideoFormat::TS);
        let delete_ts = settings.delete_ts_after_remux;
        let ffmpeg_path = settings.ffmpeg_path.clone();

        let resolved_folder = resolve_anchor_output_folder(
            &settings.output_dir,
            &room.anchor_name,
            &room.room_id,
            room.output_folder.as_deref(),
        )
        .await;

        // 持有至房間狀態寫入為止，讓瞬間結束的 FFmpeg 收尾不會早於「錄製中」狀態。
        let start_guard = self.start_gate.lock().await;
        if self.shutting_down.load(Ordering::SeqCst) {
            return;
        }

        let session_started_at = now_millis();
        let mgr_prog = Arc::clone(self);
        let room_id_prog = room.id.clone();

        let mgr_err = Arc::clone(self);
        let anchor_err = room.anchor_name.clone();
        let rid_err = room.room_id.clone();

        let mgr_exit = Arc::clone(self);
        let room_id_exit = room.id.clone();
        let room_code_exit = room.room_id.clone();
        let anchor_exit = room.anchor_name.clone();
        let ffmpeg_path_exit = ffmpeg_path.clone();

        let output_folder_for_exit = resolved_folder.clone();
        let is_segmented = settings.segment_enabled && settings.segment_seconds >= 60;

        let handle_res = start_ffmpeg_recording(
            StartRecordingOptions {
                ffmpeg_path,
                stream_url,
                output_dir: settings.output_dir.clone(),
                output_folder: Some(resolved_folder),
                anchor_name: room.anchor_name.clone(),
                room_id: room.room_id.clone(),
                format,
                segment_enabled: settings.segment_enabled,
                segment_seconds: settings.segment_seconds,
                proxy_url: if settings.proxy_url.trim().is_empty() {
                    None
                } else {
                    Some(settings.proxy_url.clone())
                },
            },
            move |duration_sec, file_size_bytes| {
                let mgr = Arc::clone(&mgr_prog);
                let id = room_id_prog.clone();
                tokio::spawn(async move {
                    {
                        let mut rooms = mgr.rooms.write().await;
                        if let Some(r) = rooms.iter_mut().find(|r| r.id == id) {
                            r.duration_sec = duration_sec;
                            if file_size_bytes > 0 {
                                r.file_size_bytes = file_size_bytes;
                            }
                        }
                    }
                    mgr.emit_rooms().await;
                });
            },
            move |line| {
                let mgr = Arc::clone(&mgr_err);
                let anchor = anchor_err.clone();
                let rid = rid_err.clone();
                tokio::spawn(async move {
                    mgr.log(
                        LogLevel::Warn,
                        LogScope::Ffmpeg,
                        &format!("[{anchor}] {line}"),
                        Some(rid),
                    )
                    .await;
                });
            },
            move |code, stopped_manually, output_path| {
                let mgr = Arc::clone(&mgr_exit);
                let id = room_id_exit.clone();
                let rid = room_code_exit.clone();
                let anchor = anchor_exit.clone();
                let ff_path = ffmpeg_path_exit.clone();
                let folder = output_folder_for_exit.clone();

                let task = tokio::spawn(async move {
                    drop(mgr.start_gate.lock().await);
                    mgr.active_handles.lock().await.remove(&id);
                    mgr.handle_recording_exit(
                        &id,
                        &rid,
                        &anchor,
                        &folder,
                        &output_path,
                        is_segmented,
                        code,
                        stopped_manually,
                        auto_remux,
                        delete_ts,
                        &ff_path,
                        session_started_at,
                    )
                    .await;
                });

                mgr_exit.track_remux(task);
            },
        )
        .await;

        let handle = match handle_res {
            Ok(h) => h,
            Err(err) => {
                {
                    let mut rooms = self.rooms.write().await;
                    if let Some(r) = rooms.iter_mut().find(|r| r.id == room.id) {
                        r.status = RoomStatus::Error;
                        r.last_error = Some(err.clone());
                    }
                }
                self.emit_rooms().await;
                self.log(
                    LogLevel::Error,
                    LogScope::Ffmpeg,
                    &format!("啟動錄製 {} 失敗：{err}", room.anchor_name),
                    Some(room.room_id),
                )
                .await;
                return;
            }
        };

        self.active_handles
            .lock()
            .await
            .insert(room.id.clone(), Arc::clone(&handle));

        {
            let mut rooms = self.rooms.write().await;
            if let Some(r) = rooms.iter_mut().find(|r| r.id == room.id) {
                r.status = RoomStatus::Recording;
                r.current_file = Some(handle.output_path.clone());
                r.output_folder = Some(handle.output_folder.clone());
                r.started_at = Some(now_millis());
                r.duration_sec = 0;
                r.file_size_bytes = 0;
                r.last_error = None;
            }
            let _ = self.store.save_rooms(&rooms).await;
        }
        drop(start_guard);
        self.emit_rooms().await;

        self.log(
            LogLevel::Info,
            LogScope::Ffmpeg,
            &format!(
                "開始錄製 {}（{}），格式 {}，輸出：{}",
                room.anchor_name,
                room.room_id,
                format.label(),
                handle.output_path
            ),
            Some(room.room_id.clone()),
        )
        .await;

        self.notify(NotifyEvent {
            event: "live_start",
            title: format!("開播錄製：{}", room.anchor_name),
            message: format!("房間 {} 已開始錄製（{}）。", room.room_id, format.label()),
            room_id: Some(room.room_id),
            anchor_name: Some(room.anchor_name),
            timestamp: Some(now_millis()),
        })
        .await;
    }

    #[allow(clippy::too_many_arguments)]
    async fn handle_recording_exit(
        &self,
        id: &str,
        room_id: &str,
        anchor_name: &str,
        output_folder: &str,
        output_path: &str,
        is_segmented: bool,
        code: Option<i32>,
        stopped_manually: bool,
        auto_remux: bool,
        delete_ts: bool,
        ffmpeg_path: &str,
        session_started_at: i64,
    ) {
        let clean_exit = stopped_manually || matches!(code, Some(0) | Some(255));

        if auto_remux {
            {
                let mut rooms = self.rooms.write().await;
                if let Some(r) = rooms.iter_mut().find(|r| r.id == id) {
                    r.status = RoomStatus::Remuxing;
                }
            }
            self.emit_rooms().await;

            if is_segmented {
                let mut converted = 0usize;
                if let Ok(mut rd) = tokio::fs::read_dir(output_folder).await {
                    while let Ok(Some(entry)) = rd.next_entry().await {
                        let path = entry.path();
                        let is_ts = path
                            .extension()
                            .and_then(|e| e.to_str())
                            .map(|e| e.eq_ignore_ascii_case("ts"))
                            .unwrap_or(false);
                        if !is_ts {
                            continue;
                        }
                        if let Ok(meta) = entry.metadata().await {
                            let mtime_ms = meta
                                .modified()
                                .ok()
                                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                                .map(|d| d.as_millis() as i64)
                                .unwrap_or(0);
                            if mtime_ms >= session_started_at - 2000 {
                                match remux_ts_to_mp4(ffmpeg_path, &path, delete_ts).await {
                                    Ok(_) => converted += 1,
                                    Err(err) => {
                                        self.log(
                                            LogLevel::Error,
                                            LogScope::Ffmpeg,
                                            &format!("{anchor_name} 分段 TS 轉 MP4 失敗：{err}"),
                                            Some(room_id.to_string()),
                                        )
                                        .await;
                                    }
                                }
                            }
                        }
                    }
                }
                self.log(
                    LogLevel::Info,
                    LogScope::Ffmpeg,
                    &format!("{anchor_name} 分段錄影已完成無損轉檔 MP4（共 {converted} 段）"),
                    Some(room_id.to_string()),
                )
                .await;
            } else if !output_path.is_empty() && Path::new(output_path).exists() {
                match remux_ts_to_mp4(ffmpeg_path, Path::new(output_path), delete_ts).await {
                    Ok(mp4_path) => {
                        {
                            let mut rooms = self.rooms.write().await;
                            if let Some(r) = rooms.iter_mut().find(|r| r.id == id) {
                                r.current_file = Some(mp4_path.clone());
                            }
                        }
                        self.log(
                            LogLevel::Info,
                            LogScope::Ffmpeg,
                            &format!("{anchor_name} 已無損轉檔為 MP4：{mp4_path}"),
                            Some(room_id.to_string()),
                        )
                        .await;
                    }
                    Err(err) => {
                        self.log(
                            LogLevel::Error,
                            LogScope::Ffmpeg,
                            &format!("{anchor_name} TS 轉 MP4 失敗：{err}"),
                            Some(room_id.to_string()),
                        )
                        .await;
                    }
                }
            }
        }

        if clean_exit {
            {
                let mut rooms = self.rooms.write().await;
                if let Some(r) = rooms.iter_mut().find(|r| r.id == id) {
                    r.status = RoomStatus::Idle;
                    r.last_error = None;
                }
            }
            self.emit_rooms().await;
            self.log(
                LogLevel::Info,
                LogScope::Ffmpeg,
                &format!("{anchor_name}（{room_id}）錄製已結束"),
                Some(room_id.to_string()),
            )
            .await;
            self.notify(NotifyEvent {
                event: "record_finish",
                title: format!("錄製完成：{anchor_name}"),
                message: format!("房間 {room_id} 錄製已結束並儲存。"),
                room_id: Some(room_id.to_string()),
                anchor_name: Some(anchor_name.to_string()),
                timestamp: Some(now_millis()),
            })
            .await;
        } else {
            let err_msg = format!("FFmpeg 異常中斷（退出碼 {}）", code.unwrap_or(-1));
            {
                let mut rooms = self.rooms.write().await;
                if let Some(r) = rooms.iter_mut().find(|r| r.id == id) {
                    r.status = RoomStatus::Error;
                    r.last_error = Some(err_msg.clone());
                }
            }
            self.emit_rooms().await;
            self.log(
                LogLevel::Error,
                LogScope::Ffmpeg,
                &format!("{anchor_name}：{err_msg}"),
                Some(room_id.to_string()),
            )
            .await;
            self.notify(NotifyEvent {
                event: "record_error",
                title: format!("錄製異常：{anchor_name}"),
                message: format!("房間 {room_id} {err_msg}"),
                room_id: Some(room_id.to_string()),
                anchor_name: Some(anchor_name.to_string()),
                timestamp: Some(now_millis()),
            })
            .await;
        }
    }

    async fn refresh_health(&self) {
        let (ffmpeg_path, output_dir, min_disk) = {
            let s = self.settings.read().await;
            (s.ffmpeg_path.clone(), s.output_dir.clone(), s.min_disk_space_gb)
        };

        let ff = check_ffmpeg(&ffmpeg_path).await;
        let free_disk_gb = tokio::task::spawn_blocking(move || get_free_disk_space_gb(&output_dir))
            .await
            .unwrap_or(0.0);
        let disk_warning = !is_disk_space_sufficient(free_disk_gb, min_disk);

        let next = SystemHealth {
            ffmpeg_available: ff.available,
            ffmpeg_version: ff.version,
            ffmpeg_error: ff.error,
            free_disk_gb,
            disk_warning,
        };
        *self.health.write().await = next.clone();
        let _ = self.app.emit(EVENT_HEALTH_UPDATED, next);
    }

    async fn enforce_disk_guard(&self) {
        let health = self.health.read().await.clone();
        if !health.disk_warning {
            return;
        }
        let active_ids: Vec<String> = self.active_handles.lock().await.keys().cloned().collect();
        if active_ids.is_empty() {
            return;
        }

        let min_gb = self.settings.read().await.min_disk_space_gb;
        let msg = format!(
            "磁碟剩餘空間僅剩 {} GB（低於 {} GB），已自動停止所有進行中的錄製以保護檔案",
            health.free_disk_gb, min_gb
        );
        self.log(LogLevel::Error, LogScope::System, &msg, None).await;
        self.notify(NotifyEvent {
            event: "disk_low",
            title: "落日錄播 · 磁碟空間不足警告".to_string(),
            message: msg,
            room_id: None,
            anchor_name: None,
            timestamp: Some(now_millis()),
        })
        .await;

        for id in active_ids {
            let _ = self.stop_record(&id).await;
        }
    }

    async fn fetch_options(&self) -> FetchLangLiveOptions {
        let s = self.settings.read().await;
        FetchLangLiveOptions {
            proxy_url: if s.proxy_url.trim().is_empty() {
                None
            } else {
                Some(s.proxy_url.clone())
            },
            cookie: if s.cookie.trim().is_empty() {
                None
            } else {
                Some(s.cookie.clone())
            },
            timeout_ms: Some(15_000),
        }
    }

    async fn notify(&self, payload: NotifyEvent) {
        let settings = self.settings.read().await.clone();
        if let Some(warn_msg) = dispatch_notification(&self.app, &settings, &payload).await {
            self.log(LogLevel::Warn, LogScope::Notify, &warn_msg, None)
                .await;
        }
    }

    async fn emit_rooms(&self) {
        let rooms = self.rooms.read().await.clone();
        let _ = self.app.emit(EVENT_ROOMS_UPDATED, rooms);
    }

    async fn log(
        &self,
        level: LogLevel,
        scope: LogScope,
        message: &str,
        room_id: Option<String>,
    ) {
        let ts = now_millis();
        let entry = LogEntry {
            id: Uuid::new_v4().to_string(),
            timestamp: ts,
            level,
            scope,
            room_id,
            message: message.to_string(),
        };

        {
            let mut logs = self.logs.write().await;
            logs.push_front(entry.clone());
            while logs.len() > MAX_LOGS {
                logs.pop_back();
            }
        }

        let _ = self.app.emit(EVENT_LOG_APPENDED, entry);
        let iso = chrono::DateTime::<Utc>::from(SystemTime::now()).to_rfc3339();
        let line = format!("[{iso}] [{}] [{}] {message}", level.as_upper(), scope.as_str());
        self.store.append_log_line(&line).await;
    }
}

#[cfg(test)]
mod smoke {
    use super::*;

    fn room(i: usize) -> RoomItem {
        serde_json::from_value(serde_json::json!({
            "id": format!("r{i}"), "roomId": format!("100{i}"), "rawInput": "x",
            "anchorName": format!("測試主播{i}"), "autoMonitor": false, "status": "idle",
            "durationSec": 0, "fileSizeBytes": 0
        }))
        .unwrap()
    }

    #[test]
    fn records_stops_and_shuts_down() {
        let app = tauri::Builder::default()
            .any_thread()
            .plugin(tauri_plugin_notification::init())
            .build(tauri::generate_context!())
            .unwrap();
        let handle = app.handle().clone();
        tauri::async_runtime::block_on(async move {
            let url = std::env::var("SMOKE_STREAM").unwrap();
            let out = std::env::temp_dir().join("smoke-out");
            let _ = std::fs::remove_dir_all(&out);
            let m = MonitorManager::create(handle).await;
            {
                let mut s = m.settings.write().await;
                s.output_dir = out.to_string_lossy().into();
                s.desktop_notify = false;
            }
            for i in 0..3 {
                m.rooms.write().await.push(room(i));
                m.begin_recording(room(i), url.clone()).await;
            }
            tokio::time::sleep(Duration::from_secs(8)).await;
            for r in m.get_rooms().await {
                println!("SMOKE {} {:?} dur={} size={}", r.id, r.status, r.duration_sec, r.file_size_bytes);
                assert_eq!(r.status, RoomStatus::Recording);
                assert!(r.duration_sec >= 2 && r.file_size_bytes > 0);
            }
            m.stop_record("r0").await.unwrap();
            m.shutdown().await;
            let mut names = vec![];
            for d in std::fs::read_dir(&out).unwrap() {
                for f in std::fs::read_dir(d.unwrap().path()).unwrap() {
                    let f = f.unwrap();
                    println!("SMOKE file {:?} {}", f.path(), f.metadata().unwrap().len());
                    names.push(f.path());
                }
            }
            assert_eq!(names.len(), 3);
            for p in names {
                assert_eq!(p.extension().unwrap(), "mp4");
                let bin = crate::ffmpeg::resolve_ffmpeg_binary("");
                let o = std::process::Command::new(bin)
                    .args(["-v", "error", "-i"]).arg(&p).args(["-f", "null", "-"]).output().unwrap();
                println!("SMOKE decode ok={} err={}", o.status.success(), String::from_utf8_lossy(&o.stderr));
                assert!(o.status.success());
            }
        });
        std::process::exit(0);
    }
}
