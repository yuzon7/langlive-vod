import { app } from 'electron'
import { mkdir, readFile, rename, writeFile } from 'fs/promises'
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
    theme: 'warm-creator',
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

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  const tmpPath = `${filePath}.tmp`
  await writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8')
  await rename(tmpPath, filePath)
}

export class AppStore {
  private readonly dir: string
  private readonly settingsPath: string
  private readonly roomsPath: string
  private readonly renameHistoryPath: string

  constructor() {
    this.dir = join(app.getPath('userData'), 'data')
    this.settingsPath = join(this.dir, 'settings.json')
    this.roomsPath = join(this.dir, 'rooms.json')
    this.renameHistoryPath = join(this.dir, '.rename-history.json')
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
      await writeJsonAtomic(this.settingsPath, settings)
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
    await mkdir(this.dir, { recursive: true })
    await writeJsonAtomic(this.settingsPath, settings)
  }

  async saveRooms(rooms: RoomItem[]): Promise<void> {
    await mkdir(this.dir, { recursive: true })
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
    await writeJsonAtomic(this.roomsPath, payload)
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
    await mkdir(this.dir, { recursive: true })
    const history = await this.loadRenameHistory()
    history.push(entry)
    await writeJsonAtomic(this.renameHistoryPath, history.slice(-1000))
  }
}
