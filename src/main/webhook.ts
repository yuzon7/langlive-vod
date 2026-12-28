import type { WebhookConfig } from '../shared/types'

export interface NotifyEvent {
  event: 'live_start' | 'record_finish' | 'record_error' | 'disk_low' | 'test'
  title: string
  message: string
  roomId?: string
  anchorName?: string
  timestamp?: number
}

export interface WebhookRequestSpec {
  url: string
  body: string
}

export function buildWebhookRequest(
  webhook: WebhookConfig,
  payload: NotifyEvent
): WebhookRequestSpec | null {
  if (webhook.type === 'telegram') {
    const token = webhook.telegramBotToken.trim()
    const chatId = webhook.telegramChatId.trim()
    if (!token || !chatId) {
      return null
    }
    return {
      url: `https://api.telegram.org/bot${token}/sendMessage`,
      body: JSON.stringify({
        chat_id: chatId,
        text: `${payload.title}\n${payload.message}`
      })
    }
  }

  const url = webhook.url.trim()
  if (!url) {
    return null
  }

  if (webhook.type === 'discord') {
    return {
      url,
      body: JSON.stringify({
        content: `**${payload.title}**\n${payload.message}`
      })
    }
  }

  return {
    url,
    body: JSON.stringify({
      event: payload.event,
      title: payload.title,
      message: payload.message,
      roomId: payload.roomId ?? null,
      anchorName: payload.anchorName ?? null,
      timestamp: payload.timestamp ?? Date.now()
    })
  }
}
