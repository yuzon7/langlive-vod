# AGENTS.md

## 隱性約定與注意事項
- 浪Live API（`https://api.lang.live/langweb/v1/room/liveinfo?room_id={room_id}`）與 FFmpeg 拉流皆需帶入 `referer: https://www.lang.live`，否則可能遭串流節點拒絕。
- 停止 FFmpeg 錄製時，必須先向子行程 `stdin` 寫入 `q\n` 進行優雅結束，避免 MP4/TS 尾部索引損毀；逾時 6 秒才送出 `SIGTERM`。
- FFmpeg 透過 `scripts/download-ffmpeg.mjs` 於打包前自動下載官方最新版 Windows Essentials 並打包至免安裝套件 `resources/ffmpeg/ffmpeg.exe`（`build/ffmpeg/` 列於 `.gitignore`，不提交進 Git）；執行時依序偵測「設定頁自訂路徑 → 內建 FFmpeg → 系統 `PATH`」。
- `DouyinLiveRecorder_v4.0.7/` 僅為本機參考目錄，已列於 `.gitignore`，切勿納入 Git 版本控制。

## 關鍵檔案路徑
- `src/shared/types.ts`：主行程與前端共享資料型別
- `src/shared/ipc.ts`：IPC 通道常數與 `LangLiveApi` 介面定義
- `src/main/langlive.ts`：浪Live 房間 ID 解析與開播資訊抓取
- `src/main/ffmpeg.ts`：FFmpeg 檢測、拉流參數組裝、分段錄製與 TS 無損轉 MP4
- `src/main/folderMatcher.ts`：掃描錄影目錄子資料夾名稱並自動反推對應實況主
- `src/main/monitor.ts`：多主播輪詢排程、磁碟空間保護與狀態機
- `src/main/webhook.ts`：Discord / Telegram / 自訂 Webhook 純請求組裝模組
- `src/main/notifier.ts`：Windows 原生桌面通知與 Webhook 發送器
- `src/main/tray.ts`：系統匣常駐與優雅結束邏輯
- `src/main/autolaunch.ts`：Windows 開機自啟動設定（支援 Portable `.exe` 真實路徑）
- `src/renderer/src/App.tsx`：主視窗框架、頂部圓弧導覽列與 12 款主題快速切換
- `src/renderer/src/themes.ts`：12 款常用軟體／開發者系統配色定義
- `scripts/download-ffmpeg.mjs`：打包前自動下載官方最新版 Windows FFmpeg 腳本
- `docs/specs/langlive-vod.md`：產品規格書
- `PROGRESS.md`：專案交接與進度追蹤檔
