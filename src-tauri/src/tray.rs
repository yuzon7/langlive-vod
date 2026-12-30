use std::sync::Arc;

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::monitor::MonitorManager;

pub fn setup_tray(app: &AppHandle, monitor: Arc<MonitorManager>) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show", "顯示主視窗", true, None::<&str>)?;
    let pause_item = MenuItem::with_id(app, "pause", "暫停 / 恢復全部監控", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "結束程式", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&show_item, &pause_item, &quit_item])?;

    let icon = Image::from_bytes(include_bytes!("../icons/icon.png"))
        .or_else(|_| Image::from_bytes(include_bytes!("../icons/icon.ico")))?;

    let monitor_menu = Arc::clone(&monitor);
    TrayIconBuilder::with_id("main-tray")
        .icon(icon)
        .tooltip("落日錄播 · LangLive VOD")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "show" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.unminimize();
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
            "pause" => {
                let mgr = Arc::clone(&monitor_menu);
                tauri::async_runtime::spawn(async move {
                    let _ = mgr.toggle_pause_all().await;
                });
            }
            "quit" => {
                let mgr = Arc::clone(&monitor_menu);
                let app_handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    mgr.shutdown().await;
                    app_handle.exit(0);
                });
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    if win.is_visible().unwrap_or(false) {
                        let _ = win.hide();
                    } else {
                        let _ = win.unminimize();
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                }
            }
        })
        .build(app)?;

    Ok(())
}
