# LangLive VOD 功能規格書

## 1. 產品定位
專為 **浪Live（LangLive）** 打造的 Windows 現代化桌面自動監控與錄製工具，全程透過桌面圖形介面操作，不需在終端機下指令。

## 2. 核心功能
1. **主播清單監控與自動錄製**
   - 支援輸入完整浪Live 網址（`https://www.lang.live/room/<room_id>`）或純數字 `room_id`。
   - 透過 `https://api.lang.live/langweb/v1/room/liveinfo?room_id={room_id}` 輪詢開播狀態與串流位址（優先 `liveurl_hls`，備援 `liveurl`）。
   - 個別主播可切換自動監控，亦支援手動「立即錄製」與「停止錄製」。
2. **FFmpeg 錄製、分段與無損轉檔**
   - 使用系統環境變數 `PATH` 的 `ffmpeg`（設定頁可覆蓋自訂路徑並重新檢測）。
   - 拉流固定帶入 `referer: https://www.lang.live`。
   - 預設錄製格式為 `TS`（防斷線損檔），錄製結束後預設自動無損轉檔為 `MP4`（`-c copy -movflags +faststart`），設定頁可切換格式（`TS / MP4 / FLV / MKV / MP3 / M4A`）與是否刪除原始 `.ts`。
   - 支援按時間分段錄製（最低 60 秒）與磁碟剩餘空間不足自動保護（低於閾值自動停錄並告警）。
3. **選填網路設定與通知**
   - 設定頁提供選填 Proxy URL 與 Cookie（預設免設定）。
   - 支援 Windows 原生桌面通知與選填 Webhook（Discord / Telegram / 自訂 JSON POST），提供一鍵測試通知。
4. **系統匣常駐與持久化**
   - 關閉視窗時預設縮至系統匣背景監控與錄製；從系統匣「停止錄製並結束程式」時，會先優雅寫入 `q\n` 結束所有 FFmpeg 行程再退出。
   - 主播清單與系統設定以原子寫入保存於 Electron `userData/data/`。

## 3. 驗收標準
- `npm run typecheck`、`npm run lint`、`npm test`、`npm run build`、`npm run build:win` 全部退出碼 `0`。
- 關閉視窗縮至系統匣、重啟後主播清單與設定完整保留。
