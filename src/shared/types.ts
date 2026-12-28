export type VideoFormat = 'TS' | 'MP4' | 'FLV' | 'MKV' | 'MP3' | 'M4A'

export type ThemeId =
  | 'dark-sunset'
  | 'warm-creator'
  | 'fluent-light'
  | 'github-light'
  | 'catppuccin-latte'
  | 'solarized-light'
  | 'github-dark'
  | 'vscode-dark'
  | 'one-dark-pro'
  | 'dracula'
  | 'nord'
  | 'tokyo-night'
  | 'catppuccin-mocha'

export type RoomStatus = 'idle' | 'checking' | 'offline' | 'recording' | 'remuxing' | 'error'

export interface RoomItem {
  id: string
  roomId: string
  rawInput: string
  anchorName: string
  avatarUrl?: string
  bio?: string
  autoMonitor: boolean
  status: RoomStatus
  lastError?: string
  currentFile?: string
  outputFolder?: string
  durationSec: number
  fileSizeBytes: number
  startedAt?: number
  lastCheckedAt?: number
}

export interface LiveInfoResult {
  roomId: string
  anchorName: string
  avatarUrl?: string
  bio?: string
  isLive: boolean
  flvUrl?: string
  m3u8Url?: string
  recordUrl?: string
}

export interface SearchAnchorResult {
  roomId: string
  anchorName: string
  avatarUrl?: string
  bio?: string
  isLive: boolean
  fansCount?: number
}

export type WebhookType = 'discord' | 'telegram' | 'custom'

export interface WebhookConfig {
  enabled: boolean
  type: WebhookType
  url: string
  telegramBotToken: string
  telegramChatId: string
}

export interface AppSettings {
  theme: ThemeId
  outputDir: string
  format: VideoFormat
  autoRemuxToMp4: boolean
  deleteTsAfterRemux: boolean
  segmentEnabled: boolean
  segmentSeconds: number
  minDiskSpaceGb: number
  pollIntervalSec: number
  ffmpegPath: string
  proxyUrl: string
  cookie: string
  desktopNotify: boolean
  webhook: WebhookConfig
  minimizeToTray: boolean
  launchAtLogin: boolean
}

export type LogLevel = 'info' | 'warn' | 'error'
export type LogScope = 'monitor' | 'ffmpeg' | 'notify' | 'system'

export interface LogEntry {
  id: string
  timestamp: number
  level: LogLevel
  scope: LogScope
  roomId?: string
  message: string
}

export interface SystemHealth {
  ffmpegAvailable: boolean
  ffmpegVersion?: string
  ffmpegError?: string
  freeDiskGb: number
  diskWarning: boolean
}

export interface WebhookTestResult {
  ok: boolean
  detail: string
}

export type FolderMatchType =
  | 'exact_name'
  | 'name_with_id'
  | 'room_id'
  | 'fuzzy_name'
  | 'online_search'

export interface FolderMatchItem {
  folderName: string
  folderPath: string
  roomId: string
  anchorName: string
  matchType: FolderMatchType
}

export interface FolderSyncResult {
  scannedDir: string
  totalFolders: number
  matched: FolderMatchItem[]
  added: FolderMatchItem[]
  unmatchedFolders: string[]
}
