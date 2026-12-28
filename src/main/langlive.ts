import { ProxyAgent, fetch as undiciFetch, type RequestInit } from 'undici'
import type { LiveInfoResult } from '../shared/types'

export const LANGLIVE_HEADERS = {
  origin: 'https://www.lang.live',
  referer: 'https://www.lang.live/',
  'user-agent': 'ios/7.830 (ios 17.0; ; iPhone 15 (A2846/A3089/A3090/A3092))'
} as const

export function parseLangLiveRoomId(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) {
    throw new Error('請輸入浪Live 直播間網址或純數字房間 ID')
  }

  if (/^\d+$/.test(trimmed)) {
    return trimmed
  }

  let normalized = trimmed
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`
  }

  let parsed: URL
  try {
    parsed = new URL(normalized)
  } catch {
    throw new Error('網址格式不正確，請輸入如 https://www.lang.live/room/123456 或純數字房間 ID')
  }

  if (!parsed.hostname.toLowerCase().endsWith('lang.live')) {
    throw new Error('僅支援浪Live（lang.live）網址或房間 ID')
  }

  const segments = parsed.pathname.split('/').filter(Boolean)
  const lastSegment = segments[segments.length - 1]
  if (!lastSegment || !/^\d+$/.test(lastSegment)) {
    throw new Error('無法從網址解析房間 ID，請確認網址結尾包含數字房間編號')
  }

  return lastSegment
}

interface LangLiveApiResponse {
  ret_code?: number
  ret_msg?: string
  data?: {
    live_info?: {
      nickname?: string
      live_status?: number
      liveurl?: string
      liveurl_hls?: string
    }
  }
}

export interface FetchLangLiveOptions {
  proxyUrl?: string
  cookie?: string
  timeoutMs?: number
  fetchImpl?: typeof undiciFetch
}

export async function fetchLangLiveInfo(
  roomId: string,
  options: FetchLangLiveOptions = {}
): Promise<LiveInfoResult> {
  const headers: Record<string, string> = { ...LANGLIVE_HEADERS }
  if (options.cookie && options.cookie.trim()) {
    headers['Cookie'] = options.cookie.trim()
  }

  const apiUrl = `https://api.lang.live/langweb/v1/room/liveinfo?room_id=${encodeURIComponent(roomId)}`
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000)

  let dispatcher: ProxyAgent | undefined
  if (options.proxyUrl && options.proxyUrl.trim()) {
    dispatcher = new ProxyAgent(options.proxyUrl.trim())
  }

  try {
    const fetchFn = options.fetchImpl ?? undiciFetch
    const init: RequestInit = {
      method: 'GET',
      headers,
      signal: controller.signal
    }
    if (dispatcher) {
      init.dispatcher = dispatcher
    }

    const response = await fetchFn(apiUrl, init)
    if (!response.ok) {
      throw new Error(`浪Live API 回傳錯誤狀態碼 HTTP ${response.status}`)
    }

    const json = (await response.json()) as LangLiveApiResponse
    const liveInfo = json.data?.live_info
    if (!liveInfo) {
      const msg = json.ret_msg ? `（${json.ret_msg}）` : ''
      throw new Error(`找不到房間 ${roomId} 的直播資訊${msg}`)
    }

    const anchorName = liveInfo.nickname?.trim() || `主播_${roomId}`
    const isLive = liveInfo.live_status === 1

    if (!isLive) {
      return {
        roomId,
        anchorName,
        isLive: false
      }
    }

    const flvUrl = liveInfo.liveurl?.trim() || undefined
    const m3u8Url = liveInfo.liveurl_hls?.trim() || undefined
    const recordUrl = m3u8Url ?? flvUrl

    return {
      roomId,
      anchorName,
      isLive: Boolean(recordUrl),
      flvUrl,
      m3u8Url,
      recordUrl
    }
  } finally {
    clearTimeout(timeout)
    if (dispatcher) {
      await dispatcher.close()
    }
  }
}
