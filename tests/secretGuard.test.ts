import { describe, expect, it } from 'vitest'
import { findBlockedFilePaths, scanDiffForSecrets } from '../scripts/git-secret-guard.mjs'

describe('git-secret-guard', () => {
  it('blocks sensitive files, runtime data, and unpublished website paths', () => {
    const blocked = findBlockedFilePaths([
      '.env',
      '.env.local',
      '.env.example',
      'certs/server.pem',
      'config.ini',
      'URL_config.ini',
      'data/settings.json',
      'data/rooms.json',
      'data/.rename-history.json',
      'website/index.html',
      'build/ffmpeg/ffmpeg.exe',
      'src/main/index.ts'
    ])

    expect(blocked.map((b) => b.file)).toEqual([
      '.env',
      '.env.local',
      'certs/server.pem',
      'config.ini',
      'URL_config.ini',
      'data/settings.json',
      'data/rooms.json',
      'data/.rename-history.json',
      'website/index.html',
      'build/ffmpeg/ffmpeg.exe'
    ])
  })

  it('detects leaked tokens, webhooks, and cookies in staged diffs', () => {
    const fakeGithubToken = ['ghp_', '1234567890abcdefghijklmnopqrstuvwxyz'].join('')
    const fakeWebhook = [
      'https://discord.com/api/webhooks/123456789012345678/',
      'abcdefghijklmnopqrstuvwxyz123456'
    ].join('')
    const diff = [
      '+++ b/src/demo.ts',
      `+const token = "${fakeGithubToken}"`,
      `+const hook = "${fakeWebhook}"`,
      '+const ok = "normal string"'
    ].join('\n')

    const hits = scanDiffForSecrets(diff)
    expect(hits).toHaveLength(2)
    expect(hits.map((h) => h.rule)).toEqual([
      'GitHub token',
      'Discord webhook URL with token'
    ])
  })
})
