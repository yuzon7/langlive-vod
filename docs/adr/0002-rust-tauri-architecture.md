# ADR-0002：v2 改用 Rust + Tauri v2

## 狀態
已採納（2026-12-30），取代 ADR-0001

## 決策
1. 後端改以 Rust + Tauri v2 實作（`src-tauri/`），前端沿用 React + TypeScript + Vite。
2. 前端只透過 `LangLiveApi` 介面呼叫後端，由 `tauriApi.ts` 實作。
3. 沿用 `%APPDATA%\langlive-vod` 的資料格式，v1 的設定與主播清單可直接使用。
4. 免安裝版改為資料夾形式：主程式旁附 `ffmpeg/ffmpeg.exe`。

## 影響
- 不再內嵌 Chromium 與 Node.js，主程式體積大幅縮小；畫面改由 Windows 的 WebView2 顯示。
- 建置需要 Rust 工具鏈與 MSVC 建置工具。
- 後端測試改用 `cargo test`，Electron 程式與 vitest 測試已移除。
