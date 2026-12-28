import { app, BrowserWindow, dialog, ipcMain, shell, type Tray } from 'electron'
import { join } from 'path'
import { IPC_CHANNELS } from '../shared/ipc'
import type { AppSettings } from '../shared/types'
import { MonitorManager } from './monitor'
import { AppStore } from './store'
import { createAppTray } from './tray'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let monitor: MonitorManager | null = null
let isQuitting = false

function sendToWindow(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 920,
    minHeight: 620,
    backgroundColor: '#0f172a',
    title: 'LangLive VOD',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  win.on('close', (event) => {
    const minimizeToTray = monitor?.getSettings().minimizeToTray ?? true
    if (!isQuitting && minimizeToTray) {
      event.preventDefault()
      win.hide()
    }
  })

  win.on('closed', () => {
    mainWindow = null
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

function registerIpcHandlers(manager: MonitorManager): void {
  ipcMain.handle(IPC_CHANNELS.ROOMS_LIST, () => manager.getRooms())
  ipcMain.handle(IPC_CHANNELS.ROOMS_ADD, (_e, input: string) => manager.addRoom(input))
  ipcMain.handle(IPC_CHANNELS.ROOMS_REMOVE, (_e, id: string) => manager.removeRoom(id))
  ipcMain.handle(IPC_CHANNELS.ROOMS_TOGGLE_MONITOR, (_e, id: string, enabled: boolean) =>
    manager.toggleMonitor(id, enabled)
  )
  ipcMain.handle(IPC_CHANNELS.ROOMS_START_MANUAL, (_e, id: string) => manager.startManualRecord(id))
  ipcMain.handle(IPC_CHANNELS.ROOMS_STOP, (_e, id: string) => manager.stopRecord(id))

  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => manager.getSettings())
  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, (_e, patch: Partial<AppSettings>) =>
    manager.updateSettings(patch)
  )
  ipcMain.handle(IPC_CHANNELS.SETTINGS_PICK_OUTPUT_DIR, async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory']
    })
    if (res.canceled || res.filePaths.length === 0) {
      return null
    }
    return res.filePaths[0] ?? null
  })
  ipcMain.handle(IPC_CHANNELS.SETTINGS_TEST_WEBHOOK, () => manager.testWebhook())

  ipcMain.handle(IPC_CHANNELS.SYSTEM_HEALTH, () => manager.getHealth())
  ipcMain.handle(IPC_CHANNELS.SYSTEM_OPEN_FOLDER, async (_e, targetPath: string) => {
    if (targetPath) {
      await shell.openPath(targetPath)
    }
  })

  ipcMain.handle(IPC_CHANNELS.LOGS_LIST, () => manager.getLogs())
  ipcMain.handle(IPC_CHANNELS.LOGS_CLEAR, () => manager.clearLogs())
}

const gotSingleLock = app.requestSingleInstanceLock()
if (!gotSingleLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore()
      }
      mainWindow.show()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.yuzon7.langlive-vod')

    const store = new AppStore()
    const { settings, rooms } = await store.init()

    monitor = new MonitorManager(store, settings, rooms, {
      onRoomsUpdated: (updated) => sendToWindow(IPC_CHANNELS.EVENT_ROOMS_UPDATED, updated),
      onLogAppended: (entry) => sendToWindow(IPC_CHANNELS.EVENT_LOG_APPENDED, entry),
      onHealthUpdated: (health) => sendToWindow(IPC_CHANNELS.EVENT_HEALTH_UPDATED, health)
    })

    registerIpcHandlers(monitor)
    mainWindow = createWindow()

    tray = createAppTray({
      getWindow: () => mainWindow,
      isPausedAll: () => monitor?.isPausedAll() ?? false,
      onTogglePauseAll: () => monitor?.togglePauseAll() ?? false,
      onQuit: () => {
        isQuitting = true
        void monitor?.shutdown().finally(() => {
          tray?.destroy()
          app.quit()
        })
      }
    })

    await monitor.start()
  })

  app.on('before-quit', (event) => {
    if (!isQuitting && monitor) {
      event.preventDefault()
      isQuitting = true
      void monitor.shutdown().finally(() => {
        tray?.destroy()
        app.quit()
      })
    }
  })
}
