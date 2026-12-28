import { Menu, Tray, nativeImage, type BrowserWindow } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'

export interface TrayOptions {
  getWindow: () => BrowserWindow | null
  isPausedAll: () => boolean
  onTogglePauseAll: () => boolean
  onQuit: () => void
}

function createTrayIcon() {
  const candidates = [
    process.resourcesPath ? join(process.resourcesPath, 'icon.ico') : '',
    process.resourcesPath ? join(process.resourcesPath, 'icon.png') : '',
    join(process.cwd(), 'build', 'icon.ico'),
    join(process.cwd(), 'build', 'icon.png')
  ].filter(Boolean)

  for (const filePath of candidates) {
    if (existsSync(filePath)) {
      const img = nativeImage.createFromPath(filePath)
      if (!img.isEmpty()) {
        return filePath.endsWith('.ico') ? img : img.resize({ width: 32, height: 32 })
      }
    }
  }

  return nativeImage.createEmpty()
}

export function createAppTray(options: TrayOptions): Tray {
  const tray = new Tray(createTrayIcon())
  tray.setToolTip('落日錄播 · LangLive VOD')

  const rebuildMenu = (): void => {
    const paused = options.isPausedAll()
    const menu = Menu.buildFromTemplate([
      {
        label: '顯示主視窗',
        click: () => {
          const win = options.getWindow()
          if (win) {
            win.show()
            win.focus()
          }
        }
      },
      {
        label: paused ? '恢復全部自動監控' : '暫停全部自動監控',
        click: () => {
          options.onTogglePauseAll()
          rebuildMenu()
        }
      },
      { type: 'separator' },
      {
        label: '停止錄製並結束程式',
        click: () => options.onQuit()
      }
    ])
    tray.setContextMenu(menu)
  }

  tray.on('double-click', () => {
    const win = options.getWindow()
    if (win) {
      win.show()
      win.focus()
    }
  })

  rebuildMenu()
  return tray
}
