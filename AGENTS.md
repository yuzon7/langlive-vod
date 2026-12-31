# AGENTS.md

本檔是 Claude 與 Google Antigravity 共用的唯一規則檔。`CLAUDE.md` 只有一行 `@AGENTS.md`，不要在裡面另寫規則，也不要新增 `GEMINI.md` 或 `.agents/rules/`。

## 兩個平台輪流開發
同一時間只由一個平台修改。給使用者看的說明在 `docs/collaboration.md`。

開工（要修改檔案前）：
1. 執行 `git status` 與 `git fetch origin`，再讀 `docs/HANDOFF.md`。
2. 有不是自己留下的未提交修改時，先停下來告訴使用者，不得還原、覆蓋、`stash` 或一併提交。
3. 接續未完成的工作：切到交接紀錄寫的分支，執行 `git pull --ff-only`。新工作：從最新的 `main` 開新分支，不直接在 `main` 修改。
4. `git pull --ff-only` 失敗代表兩邊各自改過，先停下來說明，不得強制推送或重設。

收工（使用者說「收工」、「交接」或要換平台時）：
1. 執行與修改相關的檢查；沒跑或沒過的，要照實寫進交接紀錄。
2. 更新 `docs/HANDOFF.md`：只保留目前狀態，直接改寫舊內容，不要累積日誌。
3. 逐一確認要提交的檔案，提交並推送到工作分支（不是 `main`）。做到一半也要推送，並在交接紀錄註明未完成。
4. 以 `git status -sb` 確認沒有未提交或未推送的內容，再告訴使用者分支名稱與下一步。

需要使用者先同意才能做：合併到 `main`、公開 Release、部署官網、強制推送、刪除分支或檔案備份。不得以 `--no-verify` 跳過提交檢查。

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
- `docs/HANDOFF.md`：目前進度與下一步，換平台時更新
- `docs/collaboration.md`：給使用者的雙平台操作說明
