import { Menu, Tray, nativeImage, type BrowserWindow } from 'electron'

export interface TrayOptions {
  getWindow: () => BrowserWindow | null
  isPausedAll: () => boolean
  onTogglePauseAll: () => boolean
  onQuit: () => void
}

function createTrayIcon() {
  // #16 Dracula purple-pink wave + live REC dot icon
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 256 256">' +
    '<defs><linearGradient id="fg16" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0%" stop-color="#BD93F9"/><stop offset="100%" stop-color="#FF79C6"/>' +
    '</linearGradient></defs>' +
    '<rect x="12" y="12" width="232" height="232" rx="52" fill="#282A36" stroke="#44475A" stroke-width="6"/>' +
    '<path d="M52 152 C82 96, 118 96, 146 152 C172 204, 194 186, 206 144" fill="none" stroke="url(#fg16)" stroke-width="28" stroke-linecap="round"/>' +
    '<circle cx="176" cy="76" r="24" fill="#FF5555"/>' +
    '</svg>'
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  return nativeImage.createFromDataURL(dataUrl)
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
