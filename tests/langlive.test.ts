import { describe, expect, it, vi } from 'vitest'
import {
  fetchLangLiveInfo,
  parseLangLiveRoomId,
  searchLangLiveAnchors
} from '../src/main/langlive'

describe('parseLangLiveRoomId', () => {
  it('parses pure numeric room id', () => {
    expect(parseLangLiveRoomId('1234567')).toBe('1234567')
    expect(parseLangLiveRoomId('  987654  ')).toBe('987654')
  })

  it('parses full lang.live url with or without query string', () => {
    expect(parseLangLiveRoomId('https://www.lang.live/room/556677')).toBe('556677')
    expect(parseLangLiveRoomId('https://www.lang.live/room/556677?from=share')).toBe('556677')
    expect(parseLangLiveRoomId('www.lang.live/room/556677/')).toBe('556677')
  })

  it('rejects empty or non-langlive urls', () => {
    expect(() => parseLangLiveRoomId('')).toThrow()
    expect(() => parseLangLiveRoomId('https://www.twitch.tv/someone')).toThrow()
    expect(() => parseLangLiveRoomId('https://www.lang.live/room/abc')).toThrow()
  })
})

describe('fetchLangLiveInfo', () => {
  it('parses live room with m3u8 preferred over flv', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          live_info: {
            nickname: '小浪主播',
            live_status: 1,
            liveurl: 'https://cdn.lang.live/stream.flv',
            liveurl_hls: 'https://cdn.lang.live/stream.m3u8'
          }
        }
      })
    })

    const res = await fetchLangLiveInfo('556677', {
      cookie: 'sid=abc',
      fetchImpl: mockFetch as unknown as Parameters<typeof fetchLangLiveInfo>[1] extends {
        fetchImpl?: infer F
      }
        ? F
        : never
    })

    expect(res).toEqual({
      roomId: '556677',
      anchorName: '小浪主播',
      isLive: true,
      flvUrl: 'https://cdn.lang.live/stream.flv',
      m3u8Url: 'https://cdn.lang.live/stream.m3u8',
      recordUrl: 'https://cdn.lang.live/stream.m3u8'
    })
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it('returns offline state when live_status !== 1', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          live_info: {
            nickname: '休息中主播',
            live_status: 0
          }
        }
      })
    })

    const res = await fetchLangLiveInfo('111222', {
      fetchImpl: mockFetch as unknown as Parameters<typeof fetchLangLiveInfo>[1] extends {
        fetchImpl?: infer F
      }
        ? F
        : never
    })

    expect(res).toEqual({
      roomId: '111222',
      anchorName: '休息中主播',
      avatarUrl: undefined,
      bio: undefined,
      isLive: false
    })
  })
})

describe('searchLangLiveAnchors', () => {
  it('parses Chinese search results with avatar, bio, and puts live anchors first', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ret_code: '0',
        data: {
          users: [
            {
              pfid: 1000001,
              nickname: '++小星',
              headimg: 'https://assets.lang.live/a.jpg',
              sign: '歡迎加入',
              live_status: 0,
              fans: 3400
            },
            {
              pfid: 9999999,
              nickname: '小星直播中',
              headimg: 'https://assets.lang.live/b.jpg',
              sign: '正在唱歌',
              live_status: 1,
              fans: 500
            }
          ]
        }
      })
    })

    const res = await searchLangLiveAnchors('小星', {
      fetchImpl: mockFetch as unknown as Parameters<typeof searchLangLiveAnchors>[1] extends {
        fetchImpl?: infer F
      }
        ? F
        : never
    })

    expect(res).toHaveLength(2)
    expect(res[0]).toEqual({
      roomId: '9999999',
      anchorName: '小星直播中',
      avatarUrl: 'https://assets.lang.live/b.jpg',
      bio: '正在唱歌',
      isLive: true,
      fansCount: 500
    })
    expect(res[1]?.isLive).toBe(false)
  })
})
