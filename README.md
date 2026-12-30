# 落日錄播 · LangLive VOD

[![Release](https://img.shields.io/badge/version-v1.0.0-ff8a65?style=flat-square)](https://github.com/yuzon7/langlive-vod/releases/tag/v1.0.0)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0067c0?style=flat-square)](https://langlive-vod-b126e.web.app)
[![License](https://img.shields.io/badge/license-MIT-50fa7b?style=flat-square)](./LICENSE)

專為 **浪Live（LangLive）** 打造的 Windows 現代化桌面自動監控與錄製工具。免終端機指令、免安裝 Python、免手動設定 FFmpeg，開箱即用。

- **官方網站**：https://langlive-vod-b126e.web.app
- **免安裝版下載（v1.0.0）**：[LangLive-VOD-1.0.0-x64-portable.exe](https://github.com/yuzon7/langlive-vod/releases/download/v1.0.0/LangLive-VOD-1.0.0-x64-portable.exe)
  - `SHA-256`：`8D771D5D4F1A8DAAD7A87679BF50BAEE601CA7C7370656FEF307385E131E8132`

## 核心特色

- **中文即時下拉搜尋**：輸入中文名稱、房間 ID 或浪Live 網址，即自動展開推薦清單，直接顯示是否開播中、頭像與折疊簡介，一鍵加入監控。
- **單檔免安裝 + 內建官方最新版 FFmpeg**：打包時自動納入官方 Windows Essentials 版 FFmpeg，啟動自動偵測，無需設定系統 `PATH`。
- **TS 防斷線錄製 + 無損轉 MP4**：預設以 `TS` 格式寫入避免斷網損檔，下播後自動無損快速封裝為 `MP4`；支援 `TS / MP4 / FLV / MKV / MP3 / M4A` 與定時分段。
- **智慧掃描資料夾與改名同步**：可選取既有錄影目錄，依子資料夾名稱自動反推對應實況主並加入清單；實況主改名時自動同步資料夾名稱。
- **13 款精選系統配色**：預設「極夜落日」，另內建暖陽奶油白、清爽天空藍、香草摩卡黑、北歐冰川藍等淺色與深色護眼主題。
- **系統匣靜默常駐與通知**：支援 Windows 開機自啟動（相容 Portable `.exe` 真實路徑）、磁碟剩餘空間保護、Windows 桌面通知與 Discord / Telegram / 自訂 Webhook 推播。

## 開發與建置

`main` 為 v2（Rust + Tauri v2），上方下載連結仍是 v1.0.0（Electron）；v2 尚未發布。

需求：Windows 10/11 64-bit、Node.js 22+、Rust 1.97+（MSVC 工具鏈）與 WebView2 Runtime

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run tauri:dev  # 啟動開發模式
npm run build:win  # 自動下載官方最新版 FFmpeg 並產生單檔免安裝 .exe（dist/release/）
```

以 Claude 與 Antigravity 輪流開發的方式見 [docs/collaboration.md](./docs/collaboration.md)。

## 隱私與安全

- 所有開播偵測、錄製、轉檔與設定保存皆在您的本機執行（資料存於 `%APPDATA%\langlive-vod\`；v2 會把內建 FFmpeg 解到 `%LOCALAPPDATA%\langlive-vod\ffmpeg\`），無雲端後台、無遙測回傳、無廣告。
- 本倉庫內建 `.githooks/pre-commit` 與 `.githooks/pre-push` 硬門控檢查腳本（`scripts/git-secret-guard.mjs`），防止敏感檔案、憑證與個人路徑意外提交至 Git。

## 授權

本專案採 [MIT](./LICENSE) 授權。內建的 [FFmpeg](https://ffmpeg.org/) 是獨立程式，採 GPL v3 授權，執行檔來自 [gyan.dev](https://www.gyan.dev/ffmpeg/builds/)。

## 免責聲明

本工具僅供個人合法備份與觀看使用，請遵守平台規範與相關著作權法令。
