import type {
  AppSettings,
  FolderSyncResult,
  LogEntry,
  RoomItem,
  SearchAnchorResult,
  SystemHealth,
  WebhookTestResult
} from './types'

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
