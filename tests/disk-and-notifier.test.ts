import { describe, expect, it } from 'vitest'
import { isDiskSpaceSufficient } from '../src/main/disk'
import { buildWebhookRequest } from '../src/main/webhook'

describe('disk space guard', () => {
  it('checks free space against minimum threshold', () => {
    expect(isDiskSpaceSufficient(10, 2)).toBe(true)
    expect(isDiskSpaceSufficient(1.5, 2)).toBe(false)
    expect(isDiskSpaceSufficient(0.1, 0)).toBe(true)
  })
})

describe('webhook payload builder', () => {
  it('builds Discord webhook payload', () => {
    const req = buildWebhookRequest(
      {
        enabled: true,
        type: 'discord',
        url: 'https://discord.com/api/webhooks/1/2',
        telegramBotToken: '',
        telegramChatId: ''
      },
      { event: 'live_start', title: '開播', message: '開始錄製' }
    )
    expect(req?.url).toBe('https://discord.com/api/webhooks/1/2')
    expect(JSON.parse(req?.body ?? '{}')).toEqual({ content: '**開播**\n開始錄製' })
  })

  it('builds Telegram webhook payload', () => {
    const req = buildWebhookRequest(
      {
        enabled: true,
        type: 'telegram',
        url: '',
        telegramBotToken: '123:ABC',
        telegramChatId: '999'
      },
      { event: 'record_error', title: '異常', message: '中斷' }
    )
    expect(req?.url).toBe('https://api.telegram.org/bot123:ABC/sendMessage')
    expect(JSON.parse(req?.body ?? '{}')).toEqual({ chat_id: '999', text: '異常\n中斷' })
  })
})
