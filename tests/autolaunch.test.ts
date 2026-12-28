import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    setLoginItemSettings: vi.fn(),
    getLoginItemSettings: vi.fn(() => ({ openAtLogin: false }))
  }
}))

import { resolveLaunchExecutablePath } from '../src/main/autolaunch'

describe('auto-launch helper', () => {
  it('prefers PORTABLE_EXECUTABLE_FILE when running as electron-builder portable exe', () => {
    const resolved = resolveLaunchExecutablePath(
      { PORTABLE_EXECUTABLE_FILE: 'D:\\Tools\\LangLive VOD-1.0.0-x64-portable.exe' },
      'C:\\Users\\demo\\AppData\\Local\\Temp\\abc\\LangLive VOD.exe'
    )
    expect(resolved).toBe('D:\\Tools\\LangLive VOD-1.0.0-x64-portable.exe')
  })

  it('falls back to process.execPath when not running in portable wrapper', () => {
    const resolved = resolveLaunchExecutablePath({}, 'C:\\Apps\\LangLive VOD.exe')
    expect(resolved).toBe('C:\\Apps\\LangLive VOD.exe')
  })
})
