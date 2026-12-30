pub mod autolaunch;
pub mod bundled_ffmpeg;
pub mod commands;
pub mod disk;
pub mod ffmpeg;
pub mod folder_matcher;
pub mod langlive;
pub mod monitor;
pub mod notifier;
pub mod store;
pub mod tray;
pub mod types;
pub mod webhook;

use std::sync::Arc;

use tauri::{Manager, WindowEvent};

use crate::commands::AppState;
use crate::monitor::MonitorManager;
use crate::tray::setup_tray;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 打包流程用來核對內嵌的 FFmpeg：只解壓縮就結束，不碰使用者設定。
    let mut args = std::env::args_os().skip(1);
    if args.next().is_some_and(|a| a == "--extract-ffmpeg") {
        let ok = args.next().is_some_and(|dir| {
            bundled_ffmpeg::extract_to(std::path::Path::new(&dir)).is_ok()
        });
        std::process::exit(if ok { 0 } else { 1 });
    }

    let is_autostart = std::env::args().any(|a| a == "--autostart");

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            let app_handle = app.handle().clone();
            let monitor = tauri::async_runtime::block_on(MonitorManager::create(app_handle.clone()));

            setup_tray(&app_handle, Arc::clone(&monitor))?;

            let monitor_start = Arc::clone(&monitor);
            tauri::async_runtime::spawn(async move {
                monitor_start.start().await;
            });

            if is_autostart {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
            }

            if let Some(win) = app.get_webview_window("main") {
                let monitor_close = Arc::clone(&monitor);
                let win_clone = win.clone();
                let app_close = app_handle.clone();
                win.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        let minimize = tauri::async_runtime::block_on(async {
                            monitor_close.get_settings().await.minimize_to_tray
                        });
                        if minimize {
                            api.prevent_close();
                            let _ = win_clone.hide();
                        } else {
                            api.prevent_close();
                            let mgr = Arc::clone(&monitor_close);
                            let ah = app_close.clone();
                            tauri::async_runtime::spawn(async move {
                                mgr.shutdown().await;
                                ah.exit(0);
                            });
                        }
                    }
                });
            }

            app.manage(AppState { monitor });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::rooms_list,
            commands::rooms_add,
            commands::rooms_remove,
            commands::rooms_toggle_monitor,
            commands::rooms_start_manual,
            commands::rooms_stop,
            commands::rooms_sync_folders,
            commands::rooms_search,
            commands::settings_get,
            commands::settings_update,
            commands::settings_pick_output_dir,
            commands::settings_test_webhook,
            commands::system_health,
            commands::system_open_folder,
            commands::logs_list,
            commands::logs_clear,
        ])
        .run(tauri::generate_context!())
        .expect("error while running 落日錄播 · LangLive VOD");
}
