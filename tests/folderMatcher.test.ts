import { describe, expect, it } from 'vitest'
import { matchFoldersToRooms, normalizeAnchorName } from '../src/main/folderMatcher'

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
})
