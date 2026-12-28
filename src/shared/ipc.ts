import type {
  AppSettings,
  FolderSyncResult,
  LogEntry,
  RoomItem,
  SearchAnchorResult,
  SystemHealth,
  WebhookTestResult
} from './types'

export const IPC_CHANNELS = {
  ROOMS_LIST: 'rooms:list',
  ROOMS_ADD: 'rooms:add',
  ROOMS_REMOVE: 'rooms:remove',
  ROOMS_TOGGLE_MONITOR: 'rooms:toggleMonitor',
  ROOMS_START_MANUAL: 'rooms:startManual',
  ROOMS_STOP: 'rooms:stop',
  ROOMS_SYNC_FOLDERS: 'rooms:syncFolders',
  ROOMS_SEARCH: 'rooms:search',
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  SETTINGS_PICK_OUTPUT_DIR: 'settings:pickOutputDir',
  SETTINGS_TEST_WEBHOOK: 'settings:testWebhook',
  SYSTEM_HEALTH: 'system:health',
  SYSTEM_OPEN_FOLDER: 'system:openFolder',
  LOGS_LIST: 'logs:list',
  LOGS_CLEAR: 'logs:clear',
  EVENT_ROOMS_UPDATED: 'event:roomsUpdated',
  EVENT_LOG_APPENDED: 'event:logAppended',
  EVENT_HEALTH_UPDATED: 'event:healthUpdated'
} as const

export interface LangLiveApi {
  listRooms: () => Promise<RoomItem[]>
  addRoom: (input: string) => Promise<RoomItem>
  removeRoom: (id: string) => Promise<void>
  toggleMonitor: (id: string, enabled: boolean) => Promise<RoomItem>
  startManualRecord: (id: string) => Promise<RoomItem>
  stopRecord: (id: string) => Promise<RoomItem>
  syncRoomFolders: (targetDir?: string, autoDiscover?: boolean) => Promise<FolderSyncResult>
  searchAnchors: (keyword: string) => Promise<SearchAnchorResult[]>
  getSettings: () => Promise<AppSettings>
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>
  pickOutputDir: () => Promise<string | null>
  testWebhook: () => Promise<WebhookTestResult>
  getSystemHealth: () => Promise<SystemHealth>
  openFolder: (targetPath: string) => Promise<void>
  listLogs: () => Promise<LogEntry[]>
  clearLogs: () => Promise<void>
  onRoomsUpdated: (callback: (rooms: RoomItem[]) => void) => () => void
  onLogAppended: (callback: (entry: LogEntry) => void) => () => void
  onHealthUpdated: (callback: (health: SystemHealth) => void) => () => void
}
