import { Notification } from 'electron'
import { fetch as undiciFetch } from 'undici'
import type { AppSettings, WebhookConfig, WebhookTestResult } from '../shared/types'
import {
  buildWebhookRequest,
  type NotifyEvent,
  type WebhookRequestSpec
} from './webhook'

export { buildWebhookRequest, type NotifyEvent, type WebhookRequestSpec }

export class Notifier {
  constructor(private readonly onLog: (level: 'info' | 'warn' | 'error', msg: string) => void) {}

  async notify(settings: AppSettings, payload: NotifyEvent): Promise<void> {
    if (settings.desktopNotify && Notification.isSupported()) {
      try {
        const notice = new Notification({
          title: payload.title,
          body: payload.message
        })
        notice.show()
      } catch (err) {
        this.onLog('warn', `桌面通知顯示失敗：${err instanceof Error ? err.message : String(err)}`)
      }
    }

    if (settings.webhook.enabled) {
      const result = await this.sendWebhook(settings.webhook, payload)
      if (!result.ok) {
        this.onLog('warn', `Webhook 推播失敗：${result.detail}`)
      }
    }
  }

  async sendWebhook(webhook: WebhookConfig, payload: NotifyEvent): Promise<WebhookTestResult> {
    const spec = buildWebhookRequest(webhook, payload)
    if (!spec) {
      return { ok: false, detail: 'Webhook 設定不完整，請先填入網址或 Telegram Token／Chat ID' }
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10_000)

    try {
      const res = await undiciFetch(spec.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: spec.body,
        signal: controller.signal
      })
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        return {
          ok: false,
          detail: `HTTP ${res.status}${text ? ` - ${text.slice(0, 120)}` : ''}`
        }
      }
      return { ok: true, detail: 'Webhook 推播成功' }
    } catch (err) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : String(err)
      }
    } finally {
      clearTimeout(timer)
    }
  }
}
