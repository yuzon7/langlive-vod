use chrono::Utc;
use serde_json::json;

use crate::types::{WebhookConfig, WebhookType};

#[derive(Debug, Clone)]
pub struct NotifyEvent {
    pub event: &'static str,
    pub title: String,
    pub message: String,
    pub room_id: Option<String>,
    pub anchor_name: Option<String>,
    pub timestamp: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WebhookRequestSpec {
    pub url: String,
    pub body: String,
}

pub fn build_webhook_request(
    webhook: &WebhookConfig,
    payload: &NotifyEvent,
) -> Option<WebhookRequestSpec> {
    match webhook.webhook_type {
        WebhookType::Telegram => {
            let token = webhook.telegram_bot_token.trim();
            let chat_id = webhook.telegram_chat_id.trim();
            if token.is_empty() || chat_id.is_empty() {
                return None;
            }
            let body = json!({
                "chat_id": chat_id,
                "text": format!("{}\n{}", payload.title, payload.message),
            })
            .to_string();
            Some(WebhookRequestSpec {
                url: format!("https://api.telegram.org/bot{token}/sendMessage"),
                body,
            })
        }
        WebhookType::Discord => {
            let url = webhook.url.trim();
            if url.is_empty() {
                return None;
            }
            let body = json!({
                "content": format!("**{}**\n{}", payload.title, payload.message),
            })
            .to_string();
            Some(WebhookRequestSpec {
                url: url.to_string(),
                body,
            })
        }
        WebhookType::Custom => {
            let url = webhook.url.trim();
            if url.is_empty() {
                return None;
            }
            let body = json!({
                "event": payload.event,
                "title": payload.title,
                "message": payload.message,
                "roomId": payload.room_id,
                "anchorName": payload.anchor_name,
                "timestamp": payload.timestamp.unwrap_or_else(|| Utc::now().timestamp_millis()),
            })
            .to_string();
            Some(WebhookRequestSpec {
                url: url.to_string(),
                body,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_discord_telegram_and_custom_payloads() {
        let ev = NotifyEvent {
            event: "live_start",
            title: "開播錄製：測試主播".to_string(),
            message: "已開始錄製".to_string(),
            room_id: Some("1001".to_string()),
            anchor_name: Some("測試主播".to_string()),
            timestamp: Some(1700000000000),
        };

        let discord = build_webhook_request(
            &WebhookConfig {
                enabled: true,
                webhook_type: WebhookType::Discord,
                url: "https://example.invalid/webhook".to_string(),
                ..Default::default()
            },
            &ev,
        )
        .unwrap();
        assert_eq!(discord.url, "https://example.invalid/webhook");
        assert!(discord.body.contains("**開播錄製：測試主播**"));

        let tg = build_webhook_request(
            &WebhookConfig {
                enabled: true,
                webhook_type: WebhookType::Telegram,
                telegram_bot_token: "123456:fake-token".to_string(),
                telegram_chat_id: "998877".to_string(),
                ..Default::default()
            },
            &ev,
        )
        .unwrap();
        assert!(tg.url.contains("/bot123456:fake-token/sendMessage"));
        assert!(tg.body.contains("998877"));

        let custom = build_webhook_request(
            &WebhookConfig {
                enabled: true,
                webhook_type: WebhookType::Custom,
                url: "https://example.invalid/custom".to_string(),
                ..Default::default()
            },
            &ev,
        )
        .unwrap();
        assert!(custom.body.contains("\"roomId\":\"1001\""));
    }
}
