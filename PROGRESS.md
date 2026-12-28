# PROGRESS（專案交接檔）

> 最後更新：2026-12-28 13:12 (UTC+8)

## 1. 專案目標
打造專屬 **浪Live（LangLive）** 的現代化 Windows 桌面錄製軟體（非終端機操作），提取自 `DouyinLiveRecorder v4.0.7` 的浪Live 串流抓取邏輯，並以 **Electron + React + TypeScript + Vite（electron-vite）** 實作。

## 2. 已完成實作清單
- [x] 本機資料夾更名為 `E:\AI\LangLive VOD`，GitHub 私有倉庫更名為 `https://github.com/yuzon7/langlive-vod` 並更新 `origin`
- [x] 全域長期架構原則寫入 `C:\Users\demo\.gemini\config\GEMINI.md`
- [x] 專案骨架與工具鏈設定：`package.json`、`tsconfig*.json`、`electron.vite.config.ts`、`vitest.config.ts`、`eslint.config.mjs`、`electron-builder.yml`、`.gitignore`
- [x] 已於 `E:\AI\LangLive VOD` 完成 `npm install`（注意：npm 11 曾提示 `electron` 與 `esbuild` 的 postinstall script 未自動執行，驗證前若遇 binary 缺失需執行 `npm rebuild electron esbuild` 或 `npm run install-scripts`）
- [x] 共享型別與 IPC 契約：`src/shared/types.ts`、`src/shared/ipc.ts`
- [x] 主行程核心模組：
  - `src/main/langlive.ts`（網址／房間 ID 解析、API 抓取、選填 Proxy 與 Cookie）
  - `src/main/ffmpeg.ts`（系統 PATH FFmpeg 檢測、拉流參數、分段錄製、優雅停錄、TS 無損轉 MP4）
  - `src/main/disk.ts`（磁碟空間保護）
  - `src/main/notifier.ts`（Windows 原生通知 + Discord / Telegram / 自訂 Webhook）
  - `src/main/store.ts`（設定與主播清單原子持久化）
  - `src/main/monitor.ts`（多主播輪詢與錄製排程器）
  - `src/main/tray.ts`、`src/main/index.ts`、`src/preload/index.ts`、`src/preload/index.d.ts`
- [x] 桌面 UI 頁面：`src/renderer/index.html`、`src/renderer/src/main.tsx`、`src/renderer/src/styles.css`、`src/renderer/src/utils/format.ts`、`src/renderer/src/App.tsx`、`src/renderer/src/pages/RoomsPage.tsx`、`src/renderer/src/pages/LogsPage.tsx`、`src/renderer/src/pages/SettingsPage.tsx`
- [x] 單元測試：`tests/langlive.test.ts`、`tests/ffmpeg.test.ts`、`tests/disk-and-notifier.test.ts`
- [x] 專案文件：`docs/specs/langlive-vod.md`、`docs/out-of-scope/v1-exclusions.md`、`docs/adr/0001-electron-ts-architecture.md`、`AGENTS.md`

## 3. 已完成收尾與驗證項目
- [x] 解耦 `src/main/webhook.ts` 純邏輯模組並修復 `tests/disk-and-notifier.test.ts`
- [x] 執行 `npm run typecheck`、`npm run lint`、`npm test`（3 檔 13 項全數通過）、`npm run build`，全部退出碼 `0`
- [x] 修正 `electron-builder.yml` 的 `nsis` / `portable` 檔名巨集，完成 `npm run build:win`（退出碼 `0`），產出 `dist/LangLive VOD-1.0.0-x64-setup.exe` 與 `dist/LangLive VOD-1.0.0-x64-portable.exe`
- [x] 設定倉庫本機 Git `user.name` / `user.email`，建立首次 commit 並推送至 `origin/main`

## 4. 交接備註
- 全部 v1 實作、靜態檢查、單元測試、Windows 打包與初次 Git 推送皆已完成。
