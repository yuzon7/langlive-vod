use std::time::Duration;

use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

use crate::types::{AppSettings, WebhookConfig, WebhookTestResult};
use crate::webhook::{build_webhook_request, NotifyEvent};

pub async fn send_webhook(
    webhook: &WebhookConfig,
    payload: &NotifyEvent,
) -> WebhookTestResult {
    let Some(spec) = build_webhook_request(webhook, payload) else {
        return WebhookTestResult {
            ok: false,
            detail: "Webhook 設定不完整，請先填入網址或 Telegram Token／Chat ID".to_string(),
        };
    };

    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return WebhookTestResult {
                ok: false,
                detail: format!("建立 Webhook 連線失敗：{e}"),
            }
        }
    };

    match client
        .post(&spec.url)
        .header("Content-Type", "application/json")
        .body(spec.body)
        .send()
        .await
    {
        Ok(res) => {
            if res.status().is_success() {
                WebhookTestResult {
                    ok: true,
                    detail: "Webhook 推播成功".to_string(),
                }
            } else {
                let status = res.status().as_u16();
                let text = res.text().await.unwrap_or_default();
                let snippet: String = text.chars().take(120).collect();
                WebhookTestResult {
                    ok: false,
                    detail: if snippet.is_empty() {
                        format!("HTTP {status}")
                    } else {
                        format!("HTTP {status} - {snippet}")
                    },
                }
            }
        }
        Err(err) => WebhookTestResult {
            ok: false,
            detail: err.to_string(),
        },
    }
}

pub async fn dispatch_notification(
    app: &AppHandle,
    settings: &AppSettings,
    payload: &NotifyEvent,
) -> Option<String> {
    if settings.desktop_notify {
        let _ = app
            .notification()
            .builder()
            .title(&payload.title)
            .body(&payload.message)
            .show();
    }

    if settings.webhook.enabled {
        let result = send_webhook(&settings.webhook, payload).await;
        if !result.ok {
            return Some(format!("Webhook 推播失敗：{}", result.detail));
        }
    }

    None
}
