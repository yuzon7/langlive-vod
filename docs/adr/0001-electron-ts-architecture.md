# ADR-0001：採用 Electron + React + TypeScript 單一技術棧與系統 FFmpeg

## 狀態
已由 [ADR-0002](./0002-rust-tauri-architecture.md) 取代（原於 2026-12-28 採納，適用 v1.0.0）

## 背景
需將 `DouyinLiveRecorder v4.0.7` 的浪Live 抓取與 FFmpeg 錄製能力獨立為現代化 Windows 桌面軟體，並符合「商業級主流架構、以 AI 寫程式為最優先」原則。本機已安裝 Node.js，未安裝 Rust 工具鏈。

## 決策
1. 採用 **Electron + React + TypeScript + Vite（electron-vite）**，由主行程直接以 TypeScript 呼叫浪Live API 與管理 FFmpeg 子行程，避免額外內嵌 Python 執行環境。
2. FFmpeg 預設呼叫系統環境變數 `PATH` 中的 `ffmpeg`，設定頁提供路徑覆蓋與即時檢測，不將 FFmpeg 二進位檔打包進專案。

## 影響
- 全專案統一使用嚴格型別 TypeScript（`strict: true`），前後端 IPC 契約集中於 `src/shared/`。
- 安裝包體積精簡，建置與測試流程標準化（`tsc`、`eslint`、`vitest`、`electron-builder`）。
