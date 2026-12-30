import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { LangLiveApi } from '../../shared/ipc'
import type {
  AppSettings,
  FolderSyncResult,
  LogEntry,
  RoomItem,
  SearchAnchorResult,
  SystemHealth,
  WebhookTestResult
} from '../../shared/types'

function createEventSubscriber<T>(eventName: string) {
  return (callback: (payload: T) => void): (() => void) => {
    let active = true
    let unlistenFn: (() => void) | null = null

    void listen<T>(eventName, (event) => {
      if (active) {
        callback(event.payload)
      }
    }).then((unlisten) => {
      if (!active) {
        unlisten()
      } else {
        unlistenFn = unlisten
      }
    })

    return () => {
      active = false
      if (unlistenFn) {
        unlistenFn()
        unlistenFn = null
      }
    }
  }
}

export const tauriApi: LangLiveApi = {
  listRooms: () => invoke<RoomItem[]>('rooms_list'),
  addRoom: (input: string) => invoke<RoomItem>('rooms_add', { input }),
  removeRoom: (id: string) => invoke<void>('rooms_remove', { id }),
  toggleMonitor: (id: string, enabled: boolean) =>
    invoke<RoomItem>('rooms_toggle_monitor', { id, enabled }),
  startManualRecord: (id: string) => invoke<RoomItem>('rooms_start_manual', { id }),
  stopRecord: (id: string) => invoke<RoomItem>('rooms_stop', { id }),
  syncRoomFolders: (targetDir?: string, autoDiscover?: boolean) =>
    invoke<FolderSyncResult>('rooms_sync_folders', {
      targetDir: targetDir ?? null,
      autoDiscover: autoDiscover ?? false
    }),
  searchAnchors: (keyword: string) => invoke<SearchAnchorResult[]>('rooms_search', { keyword }),
  getSettings: () => invoke<AppSettings>('settings_get'),
  updateSettings: (patch: Partial<AppSettings>) =>
    invoke<AppSettings>('settings_update', { patch }),
  pickOutputDir: () => invoke<string | null>('settings_pick_output_dir'),
  testWebhook: () => invoke<WebhookTestResult>('settings_test_webhook'),
  getSystemHealth: () => invoke<SystemHealth>('system_health'),
  openFolder: (targetPath: string) => invoke<void>('system_open_folder', { targetPath }),
  listLogs: () => invoke<LogEntry[]>('logs_list'),
  clearLogs: () => invoke<void>('logs_clear'),
  onRoomsUpdated: createEventSubscriber<RoomItem[]>('event:roomsUpdated'),
  onLogAppended: createEventSubscriber<LogEntry>('event:logAppended'),
  onHealthUpdated: createEventSubscriber<SystemHealth>('event:healthUpdated')
}
