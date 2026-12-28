import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS, type LangLiveApi } from '../shared/ipc'
import type { AppSettings, LogEntry, RoomItem, SystemHealth } from '../shared/types'

const langliveApi: LangLiveApi = {
  listRooms: () => ipcRenderer.invoke(IPC_CHANNELS.ROOMS_LIST),
  addRoom: (input: string) => ipcRenderer.invoke(IPC_CHANNELS.ROOMS_ADD, input),
  removeRoom: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.ROOMS_REMOVE, id),
  toggleMonitor: (id: string, enabled: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.ROOMS_TOGGLE_MONITOR, id, enabled),
  startManualRecord: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.ROOMS_START_MANUAL, id),
  stopRecord: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.ROOMS_STOP, id),
  syncRoomFolders: (targetDir?: string, autoDiscover?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.ROOMS_SYNC_FOLDERS, targetDir, autoDiscover),
  searchAnchors: (keyword: string) => ipcRenderer.invoke(IPC_CHANNELS.ROOMS_SEARCH, keyword),
  getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
  updateSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
  pickOutputDir: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_PICK_OUTPUT_DIR),
  testWebhook: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_TEST_WEBHOOK),
  getSystemHealth: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_HEALTH),
  openFolder: (targetPath: string) => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_OPEN_FOLDER, targetPath),
  listLogs: () => ipcRenderer.invoke(IPC_CHANNELS.LOGS_LIST),
  clearLogs: () => ipcRenderer.invoke(IPC_CHANNELS.LOGS_CLEAR),
  onRoomsUpdated: (callback: (rooms: RoomItem[]) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, rooms: RoomItem[]): void => {
      callback(rooms)
    }
    ipcRenderer.on(IPC_CHANNELS.EVENT_ROOMS_UPDATED, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.EVENT_ROOMS_UPDATED, listener)
  },
  onLogAppended: (callback: (entry: LogEntry) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, entry: LogEntry): void => {
      callback(entry)
    }
    ipcRenderer.on(IPC_CHANNELS.EVENT_LOG_APPENDED, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.EVENT_LOG_APPENDED, listener)
  },
  onHealthUpdated: (callback: (health: SystemHealth) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, health: SystemHealth): void => {
      callback(health)
    }
    ipcRenderer.on(IPC_CHANNELS.EVENT_HEALTH_UPDATED, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.EVENT_HEALTH_UPDATED, listener)
  }
}

contextBridge.exposeInMainWorld('langliveApi', langliveApi)
