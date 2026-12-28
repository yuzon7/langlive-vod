import { describe, expect, it } from 'vitest'
import {
  extractSearchKeywords,
  matchFoldersToRooms,
  normalizeAnchorName,
  pickBestSearchCandidate
} from '../src/main/folderMatcher'

describe('folderMatcher', () => {
  const sampleRooms = [
    { roomId: '1000001', anchorName: '++小星💕' },
    { roomId: '1000002', anchorName: '星光小兔💘兔兔🪽' },
    { roomId: '1000003', anchorName: 'Sunny🍀💫💫' },
    { roomId: '1000004', anchorName: '活力💗小晴💗' },
    { roomId: '1000005', anchorName: '💯阿軒💯' },
    { roomId: '1000006', anchorName: 'momo🥭🧚‍♀️' },
    { roomId: '1000007', anchorName: 'Luna露娜🐸✨' }
  ]

  it('normalizes anchor names by stripping emojis and punctuation', () => {
    expect(normalizeAnchorName('++小星💕')).toBe('小星')
    expect(normalizeAnchorName('Sunny🍀💫💫')).toBe('sunny')
    expect(normalizeAnchorName('Luna露娜🐸✨')).toBe('luna露娜')
  })

  it('matches all DouyinLiveRecorder exact streamer folder names', () => {
    const folders = [
      '++小星💕',
      'Sunny🍀💫💫',
      'Luna露娜🐸✨',
      'momo🥭🧚‍♀️',
      '💯阿軒💯',
      '活力💗小晴💗',
      '星光小兔💘兔兔🪽'
    ]

    const result = matchFoldersToRooms('/recordings/langlive', folders, sampleRooms)
    expect(result.matched).toHaveLength(7)
    expect(result.unmatchedFolders).toHaveLength(0)
    expect(result.matched.every((m) => m.matchType === 'exact_name')).toBe(true)
  })

  it('matches folders by fuzzy name or roomId when emojis are stripped or renamed', () => {
    const folders = ['Sunny', '小晴_1000004', '未知資料夾']
    const result = matchFoldersToRooms('/recordings/langlive', folders, sampleRooms)

    expect(result.matched).toHaveLength(2)
    expect(result.matched[0]).toMatchObject({
      folderName: 'Sunny',
      roomId: '1000003',
      matchType: 'fuzzy_name'
    })
    expect(result.matched[1]).toMatchObject({
      folderName: '小晴_1000004',
      roomId: '1000004',
      matchType: 'room_id'
    })
    expect(result.unmatchedFolders).toEqual(['未知資料夾'])
  })

  it('extracts progressive fallback search keywords from folder names', () => {
    expect(extractSearchKeywords('星光小兔💘兔兔🪽')).toEqual([
      '星光小兔💘兔兔🪽',
      '星光小兔 兔兔',
      '兔兔',
      '星光小兔'
    ])
  })

  it('picks the closest matching streamer candidate by normalized similarity and rejects weak hits', () => {
    const best = pickBestSearchCandidate('星光小兔💘兔兔🪽', [
      { roomId: '2000099', anchorName: 'demo小西💘', isLive: false, fansCount: 5000 },
      { roomId: '1000002', anchorName: '星光小兔💘兔兔🪽', isLive: false, fansCount: 1200 }
    ])
    expect(best?.roomId).toBe('1000002')

    const weakOnly = pickBestSearchCandidate('星光小兔💘兔兔🪽', [
      { roomId: '2000099', anchorName: 'demo小西💘', isLive: false, fansCount: 5000 }
    ])
    expect(weakOnly).toBeNull()
  })

  it('matches renamed streamer folder using hidden rename history or shared segment', () => {
    const rooms = [{ roomId: '1000002', anchorName: '生日月🥳兔兔🪽' }]
    const bySegment = matchFoldersToRooms('/recordings/langlive', ['星光小兔💘兔兔🪽'], rooms)
    expect(bySegment.matched).toHaveLength(1)
    expect(bySegment.matched[0]?.roomId).toBe('1000002')

    const byHistory = matchFoldersToRooms(
      '/recordings/langlive',
      ['完全不同的舊名字'],
      rooms,
      [{ roomId: '1000002', oldFolderName: '完全不同的舊名字', newFolderName: '生日月🥳兔兔🪽' }]
    )
    expect(byHistory.matched).toHaveLength(1)
    expect(byHistory.matched[0]?.roomId).toBe('1000002')
  })
})
