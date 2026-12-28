import { ProxyAgent, fetch as undiciFetch, type RequestInit } from 'undici'
import type { LiveInfoResult, SearchAnchorResult } from '../shared/types'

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
  ret_code?: number | string
  ret_msg?: string
  data?: {
    live_info?: {
      nickname?: string
      headimg?: string
      sign?: string
      live_status?: number
      liveurl?: string
      liveurl_hls?: string
    }
  }
}

interface LangLiveSearchUser {
  pfid?: number | string
  uid?: number | string
  nickname?: string
  headimg?: string
  sign?: string
  live_status?: number
  fans?: number
}

interface LangLiveSearchResponse {
  ret_code?: number | string
  ret_msg?: string
  data?: {
    users?: LangLiveSearchUser[]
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
    const avatarUrl = liveInfo.headimg?.trim() || undefined
    const bio = liveInfo.sign?.trim() || undefined
    const isLive = liveInfo.live_status === 1

    if (!isLive) {
      return {
        roomId,
        anchorName,
        avatarUrl,
        bio,
        isLive: false
      }
    }

    const flvUrl = liveInfo.liveurl?.trim() || undefined
    const m3u8Url = liveInfo.liveurl_hls?.trim() || undefined
    const recordUrl = m3u8Url ?? flvUrl

    return {
      roomId,
      anchorName,
      avatarUrl,
      bio,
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

export async function searchLangLiveAnchors(
  keyword: string,
  options: FetchLangLiveOptions = {}
): Promise<SearchAnchorResult[]> {
  const trimmed = keyword.trim()
  if (!trimmed) {
    return []
  }

  const headers: Record<string, string> = { ...LANGLIVE_HEADERS }
  if (options.cookie && options.cookie.trim()) {
    headers['Cookie'] = options.cookie.trim()
  }

  const apiUrl = `https://api.lang.live/langweb/v1/search/global?keyword=${encodeURIComponent(trimmed)}&page=1&limit=20`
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
      throw new Error(`浪Live 搜尋 API 回傳錯誤狀態碼 HTTP ${response.status}`)
    }

    const json = (await response.json()) as LangLiveSearchResponse
    const users = json.data?.users ?? []
    const results: SearchAnchorResult[] = []

    for (const user of users) {
      const id = String(user.pfid ?? user.uid ?? '').trim()
      if (!id) {
        continue
      }
      results.push({
        roomId: id,
        anchorName: user.nickname?.trim() || `主播_${id}`,
        avatarUrl: user.headimg?.trim() || undefined,
        bio: user.sign?.trim() || undefined,
        isLive: user.live_status === 1,
        fansCount: typeof user.fans === 'number' ? user.fans : undefined
      })
    }

    // Show currently live streamers first, then by fans count descending
    results.sort((a, b) => {
      if (a.isLive !== b.isLive) {
        return a.isLive ? -1 : 1
      }
      return (b.fansCount ?? 0) - (a.fansCount ?? 0)
    })

    return results
  } finally {
    clearTimeout(timeout)
    if (dispatcher) {
      await dispatcher.close()
    }
  }
}
