# AGENTS.md

## 隱性約定與注意事項
- 浪Live API（`https://api.lang.live/langweb/v1/room/liveinfo?room_id={room_id}`）與 FFmpeg 拉流皆需帶入 `referer: https://www.lang.live`，否則可能遭串流節點拒絕。
- 停止 FFmpeg 錄製時，必須先向子行程 `stdin` 寫入 `q\n` 進行優雅結束，避免 MP4/TS 尾部索引損毀；逾時 6 秒才強制終止。
- FFmpeg 的 `-stats` 進度列以 `\r` 結尾，讀取 stderr 時 `\r` 與 `\n` 都要視為行尾，否則錄製中收不到進度。
- 結束程式必須等 `MonitorManager::shutdown()` 完成；錄製收尾（含轉檔）要在 `RecordingHandle::stop()` 返回前同步登記。
- 這是公開存放庫：測試與範例只能用虛構的主播名稱與房間 ID（例如 `1000001`），不得放入真實清單或個人路徑。
- 發布版是單一 exe：`npm run build:win` 先下載官方 FFmpeg 到 `build/ffmpeg/`（不提交），再以 feature `embed-ffmpeg` 壓縮內嵌。首次使用時解到 `%LOCALAPPDATA%\langlive-vod\ffmpeg\<雜湊>\`。執行時依序偵測「設定頁自訂路徑 → 內嵌 FFmpeg → 主程式旁的 FFmpeg → 系統 `PATH`」。
- v1 的開機自啟動登錄值名稱是 AppUserModelId，與 v2 的 `LangLiveVOD` 不同；`autolaunch.rs` 啟動時會接手並刪除舊值，避免兩版同時錄製。

## 關鍵檔案路徑
後端（Rust + Tauri v2，`src-tauri/src/`）：
- `lib.rs`：Tauri 啟動、單一執行個體、視窗關閉行為
- `commands.rs`：前端可呼叫的指令
- `types.rs`：共享資料型別，須與 `src/shared/types.ts` 一致
- `langlive.rs`：浪Live 房間 ID 解析、開播資訊與主播搜尋
- `ffmpeg.rs`：FFmpeg 檢測、拉流參數組裝、分段錄製與 TS 無損轉 MP4
- `bundled_ffmpeg.rs`：解出並驗證內嵌的 FFmpeg
- `folder_matcher.rs`：依子資料夾名稱自動反推對應實況主
- `monitor.rs`：多主播輪詢排程、磁碟空間保護、狀態機與結束流程
- `store.rs`：設定、主播清單與紀錄檔的持久化（`%APPDATA%\langlive-vod`）
- `webhook.rs`、`notifier.rs`：Webhook 請求組裝、桌面通知與發送
- `tray.rs`、`autolaunch.rs`、`disk.rs`：系統匣、開機自啟動、磁碟空間

前端（React + TypeScript）：
- `src/shared/types.ts`、`src/shared/ipc.ts`：資料型別與 `LangLiveApi` 介面
- `src/renderer/src/tauriApi.ts`：以 Tauri `invoke`／事件實作 `LangLiveApi`
- `src/renderer/src/App.tsx`、`src/renderer/src/themes.ts`：主視窗與 13 款主題

腳本與文件：
- `scripts/download-ffmpeg.mjs`、`scripts/package-portable.mjs`：下載 FFmpeg、檢查並產生單檔發布版
- `scripts/build-release.mjs`、`scripts/release-privacy-check.mjs`：編譯時去除 exe 內的本機路徑，打包時檢查成品；發布檔一律用 `npm run build:win` 產生
- `scripts/git-secret-guard.mjs`：提交與推送前的敏感內容檢查
- `docs/specs/langlive-vod.md`：產品規格書
