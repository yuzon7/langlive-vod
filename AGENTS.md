# AGENTS.md

## 隱性約定與注意事項
- 浪Live API（`https://api.lang.live/langweb/v1/room/liveinfo?room_id={room_id}`）與 FFmpeg 拉流皆需帶入 `referer: https://www.lang.live`，否則可能遭串流節點拒絕。
- 停止 FFmpeg 錄製時，必須先向子行程 `stdin` 寫入 `q\n` 進行優雅結束，避免 MP4/TS 尾部索引損毀；逾時 6 秒才送出 `SIGTERM`。
- FFmpeg 預設走系統 `PATH`（不打包進倉庫與安裝包）；測試或開發機若未將 FFmpeg 加入 `PATH`，可在設定頁指定本機路徑。
- `DouyinLiveRecorder_v4.0.7/` 僅為本機參考目錄，已列於 `.gitignore`，切勿納入 Git 版本控制。

## 關鍵檔案路徑
- `src/shared/types.ts`：主行程與前端共享資料型別
- `src/shared/ipc.ts`：IPC 通道常數與 `LangLiveApi` 介面定義
- `src/main/langlive.ts`：浪Live 房間 ID 解析與開播資訊抓取
- `src/main/ffmpeg.ts`：FFmpeg 檢測、拉流參數組裝、分段錄製與 TS 無損轉 MP4
- `src/main/monitor.ts`：多主播輪詢排程、磁碟空間保護與狀態機
- `src/main/webhook.ts`：Discord / Telegram / 自訂 Webhook 純請求組裝模組
- `src/main/notifier.ts`：Windows 原生桌面通知與 Webhook 發送器
- `src/main/tray.ts`：系統匣常駐與優雅結束邏輯
- `src/renderer/src/App.tsx`：主視窗框架與分頁切換
- `docs/specs/langlive-vod.md`：產品規格書
- `PROGRESS.md`：專案交接與進度追蹤檔
