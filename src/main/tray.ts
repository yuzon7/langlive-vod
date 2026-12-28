import { Menu, Tray, nativeImage, type BrowserWindow } from 'electron'

export interface TrayOptions {
  getWindow: () => BrowserWindow | null
  isPausedAll: () => boolean
  onTogglePauseAll: () => boolean
  onQuit: () => void
}

function createTrayIcon() {
  // 16x16 indigo circle icon encoded as inline SVG data URL for zero external asset dependency
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">' +
    '<rect width="16" height="16" rx="4" fill="#4f46e5"/>' +
    '<circle cx="8" cy="8" r="4" fill="#f43f5e"/>' +
    '</svg>'
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  return nativeImage.createFromDataURL(dataUrl)
}

export function createAppTray(options: TrayOptions): Tray {
  const tray = new Tray(createTrayIcon())
  tray.setToolTip('LangLive VOD - 浪Live 自動錄製工具')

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
