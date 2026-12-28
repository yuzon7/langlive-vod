import { app } from 'electron'
import { randomUUID } from 'crypto'
import { appendFile, mkdir, readFile, rename, stat, writeFile } from 'fs/promises'
import { existsSync } from 'fs'
import { join } from 'path'
import type { AppSettings, RoomItem } from '../shared/types'

export interface PersistedRoom {
  id: string
  roomId: string
  rawInput: string
  anchorName: string
  avatarUrl?: string
  bio?: string
  autoMonitor: boolean
  outputFolder?: string
}

export interface RenameHistoryEntry {
  roomId: string
  oldFolderName: string
  newFolderName: string
  oldFolderPath: string
  newFolderPath: string
  renamedAt: number
}

export function createDefaultSettings(): AppSettings {
  return {
    theme: 'dark-sunset',
    outputDir: join(app.getPath('videos'), 'LangLive VOD'),
    format: 'TS',
    autoRemuxToMp4: true,
    deleteTsAfterRemux: true,
    segmentEnabled: false,
    segmentSeconds: 1800,
    minDiskSpaceGb: 2,
    pollIntervalSec: 30,
    ffmpegPath: '',
    proxyUrl: '',
    cookie: '',
    desktopNotify: true,
    webhook: {
      enabled: false,
      type: 'discord',
      url: '',
      telegramBotToken: '',
      telegramChatId: ''
    },
    minimizeToTray: true,
    launchAtLogin: false
  }
}

const MAX_LOG_BYTES = 2 * 1024 * 1024

export class AppStore {
  private readonly dir: string
  private readonly logsDir: string
  private readonly logFilePath: string
  private readonly settingsPath: string
  private readonly roomsPath: string
  private readonly renameHistoryPath: string
  private writeQueue: Promise<void> = Promise.resolve()

  constructor() {
    this.dir = join(app.getPath('userData'), 'data')
    this.logsDir = join(app.getPath('userData'), 'logs')
    this.logFilePath = join(this.logsDir, 'app.log')
    this.settingsPath = join(this.dir, 'settings.json')
    this.roomsPath = join(this.dir, 'rooms.json')
    this.renameHistoryPath = join(this.dir, '.rename-history.json')
  }

  private enqueueWriteJson(filePath: string, data: unknown): Promise<void> {
    const task = this.writeQueue.then(async () => {
      await mkdir(this.dir, { recursive: true })
      const tmpPath = `${filePath}.${randomUUID()}.tmp`
      await writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8')
      await rename(tmpPath, filePath)
    })
    this.writeQueue = task.catch(() => undefined)
    return task
  }

  async init(): Promise<{ settings: AppSettings; rooms: RoomItem[] }> {
    await mkdir(this.dir, { recursive: true })
    const defaults = createDefaultSettings()

    let settings = defaults
    if (existsSync(this.settingsPath)) {
      try {
        const raw = await readFile(this.settingsPath, 'utf8')
        const parsed = JSON.parse(raw) as Partial<AppSettings>
        settings = {
          ...defaults,
          ...parsed,
          webhook: {
            ...defaults.webhook,
            ...(parsed.webhook ?? {})
          }
        }
      } catch {
        settings = defaults
      }
    } else {
      await this.enqueueWriteJson(this.settingsPath, settings)
    }

    let rooms: RoomItem[] = []
    if (existsSync(this.roomsPath)) {
      try {
        const raw = await readFile(this.roomsPath, 'utf8')
        const persisted = JSON.parse(raw) as PersistedRoom[]
        rooms = persisted.map((item) => ({
          id: item.id,
          roomId: item.roomId,
          rawInput: item.rawInput,
          anchorName: item.anchorName,
          avatarUrl: item.avatarUrl,
          bio: item.bio,
          autoMonitor: item.autoMonitor,
          outputFolder: item.outputFolder,
          status: 'idle',
          durationSec: 0,
          fileSizeBytes: 0
        }))
      } catch {
        rooms = []
      }
    }

    return { settings, rooms }
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    await this.enqueueWriteJson(this.settingsPath, settings)
  }

  async saveRooms(rooms: RoomItem[]): Promise<void> {
    const payload: PersistedRoom[] = rooms.map((room) => ({
      id: room.id,
      roomId: room.roomId,
      rawInput: room.rawInput,
      anchorName: room.anchorName,
      avatarUrl: room.avatarUrl,
      bio: room.bio,
      autoMonitor: room.autoMonitor,
      outputFolder: room.outputFolder
    }))
    await this.enqueueWriteJson(this.roomsPath, payload)
  }

  async loadRenameHistory(): Promise<RenameHistoryEntry[]> {
    if (!existsSync(this.renameHistoryPath)) {
      return []
    }
    try {
      const raw = await readFile(this.renameHistoryPath, 'utf8')
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? (parsed as RenameHistoryEntry[]) : []
    } catch {
      return []
    }
  }

  async appendRenameHistory(entry: RenameHistoryEntry): Promise<void> {
    const history = await this.loadRenameHistory()
    history.push(entry)
    await this.enqueueWriteJson(this.renameHistoryPath, history.slice(-1000))
  }

  async appendLogLine(line: string): Promise<void> {
    try {
      await mkdir(this.logsDir, { recursive: true })
      if (existsSync(this.logFilePath)) {
        const info = await stat(this.logFilePath)
        if (info.size >= MAX_LOG_BYTES) {
          await rename(this.logFilePath, `${this.logFilePath}.1`).catch(() => undefined)
        }
      }
      await appendFile(this.logFilePath, `${line}\n`, 'utf8')
    } catch {
      // Do not crash app on disk log failure
    }
  }
}
