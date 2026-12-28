import { randomUUID } from 'crypto'
import { existsSync } from 'fs'
import { readdir, rename, stat } from 'fs/promises'
import { basename, dirname, join } from 'path'
import type {
  AppSettings,
  FolderSyncResult,
  LogEntry,
  LogLevel,
  LogScope,
  RoomItem,
  SearchAnchorResult,
  SystemHealth
} from '../shared/types'
import { getFreeDiskSpaceGb, isDiskSpaceSufficient } from './disk'
import {
  checkFfmpeg,
  remuxTsToMp4,
  sanitizeFileName,
  startFfmpegRecording,
  type RecordingHandle
} from './ffmpeg'
import {
  extractSearchKeywords,
  pickBestSearchCandidate,
  resolveAnchorOutputFolder,
  scanAndMatchFolders
} from './folderMatcher'
import { fetchLangLiveInfo, parseLangLiveRoomId, searchLangLiveAnchors } from './langlive'
import { Notifier } from './notifier'
import type { AppStore } from './store'

export interface MonitorCallbacks {
  onRoomsUpdated: (rooms: RoomItem[]) => void
  onLogAppended: (entry: LogEntry) => void
  onHealthUpdated: (health: SystemHealth) => void
}

const MAX_LOGS = 500

export class MonitorManager {
  private settings: AppSettings
  private rooms: RoomItem[]
  private logs: LogEntry[] = []
  private readonly activeHandles = new Map<string, RecordingHandle>()
  private readonly pendingRemux = new Set<Promise<void>>()
  private readonly notifier: Notifier
  private pollTimer: NodeJS.Timeout | null = null
  private diskTimer: NodeJS.Timeout | null = null
  private pollInFlight = false
  private pausedAll = false
  private health: SystemHealth = {
    ffmpegAvailable: false,
    freeDiskGb: 0,
    diskWarning: false
  }

  constructor(
    private readonly store: AppStore,
    initialSettings: AppSettings,
    initialRooms: RoomItem[],
    private readonly callbacks: MonitorCallbacks
  ) {
    this.settings = initialSettings
    this.rooms = initialRooms
    this.notifier = new Notifier((level, msg) => this.log(level, 'notify', msg))
  }

  async start(): Promise<void> {
    await this.refreshHealth()
    await this.syncFolders(this.settings.outputDir, true)
    this.schedulePolling()
    this.diskTimer = setInterval(() => {
      void this.refreshHealth().then(() => this.enforceDiskGuard())
    }, 30_000)
    this.log('info', 'system', '浪Live 錄製服務已啟動')
    void this.pollCycle()
  }

  async shutdown(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    if (this.diskTimer) {
      clearInterval(this.diskTimer)
      this.diskTimer = null
    }
    const stops = Array.from(this.activeHandles.values()).map((handle) => handle.stop())
    await Promise.allSettled(stops)
    this.activeHandles.clear()
    if (this.pendingRemux.size > 0) {
      await Promise.allSettled(Array.from(this.pendingRemux))
    }
  }

  isPausedAll(): boolean {
    return this.pausedAll
  }

  togglePauseAll(): boolean {
    this.pausedAll = !this.pausedAll
    this.log('info', 'monitor', this.pausedAll ? '已暫停全部自動監控' : '已恢復全部自動監控')
    if (!this.pausedAll) {
      void this.pollCycle()
    }
    return this.pausedAll
  }

  getRooms(): RoomItem[] {
    return this.rooms.map((r) => ({ ...r }))
  }

  getSettings(): AppSettings {
    return { ...this.settings, webhook: { ...this.settings.webhook } }
  }

  getLogs(): LogEntry[] {
    return [...this.logs]
  }

  clearLogs(): void {
    this.logs = []
  }

  async getHealth(): Promise<SystemHealth> {
    await this.refreshHealth()
    return { ...this.health }
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const prevPoll = this.settings.pollIntervalSec
    const prevOutputDir = this.settings.outputDir
    this.settings = {
      ...this.settings,
      ...patch,
      webhook: patch.webhook
        ? { ...this.settings.webhook, ...patch.webhook }
        : this.settings.webhook
    }
    await this.store.saveSettings(this.settings)
    if (this.settings.pollIntervalSec !== prevPoll) {
      this.schedulePolling()
    }
    if (patch.outputDir !== undefined && this.settings.outputDir !== prevOutputDir) {
      await this.syncFolders(this.settings.outputDir, true)
    }
    await this.refreshHealth()
    this.log('info', 'system', '系統設定已儲存')
    return this.getSettings()
  }

  private async renameFolderToLatestAnchorName(room: RoomItem): Promise<boolean> {
    if (
      !room.outputFolder ||
      this.activeHandles.has(room.id) ||
      room.status === 'recording' ||
      room.status === 'remuxing' ||
      !existsSync(room.outputFolder)
    ) {
      return false
    }

    const oldFolderPath = room.outputFolder
    const oldFolderName = basename(oldFolderPath)
    const desiredFolderName = sanitizeFileName(room.anchorName)
    if (!desiredFolderName || desiredFolderName === oldFolderName) {
      return false
    }

    const newFolderPath = join(dirname(oldFolderPath), desiredFolderName)
    if (existsSync(newFolderPath)) {
      return false
    }

    try {
      await rename(oldFolderPath, newFolderPath)
      room.outputFolder = newFolderPath
      await this.store.appendRenameHistory({
        roomId: room.roomId,
        oldFolderName,
        newFolderName: desiredFolderName,
        oldFolderPath,
        newFolderPath,
        renamedAt: Date.now()
      })
      return true
    } catch {
      return false
    }
  }

  async syncFolders(
    targetDir?: string,
    silentIfEmpty = false,
    autoDiscover = false
  ): Promise<FolderSyncResult> {
    const scanDir = (targetDir || this.settings.outputDir).trim()
    const renameHistory = await this.store.loadRenameHistory()
    const result = await scanAndMatchFolders(scanDir, this.rooms, renameHistory)

    let changed = false
    for (const match of result.matched) {
      const room = this.rooms.find((r) => r.roomId === match.roomId)
      if (room) {
        if (room.outputFolder !== match.folderPath) {
          room.outputFolder = match.folderPath
          changed = true
        }
        const renamed = await this.renameFolderToLatestAnchorName(room)
        if (renamed) {
          match.folderPath = room.outputFolder ?? match.folderPath
          match.folderName = basename(match.folderPath)
          changed = true
        }
      }
    }

    if (autoDiscover && result.unmatchedFolders.length > 0) {
      const stillUnmatched: string[] = []
      const newlyAddedIds: string[] = []

      for (const folderName of result.unmatchedFolders) {
        const folderPath = join(scanDir, folderName)
        let best: SearchAnchorResult | null = null

        for (const kw of extractSearchKeywords(folderName)) {
          try {
            const hits = await searchLangLiveAnchors(kw, {
              proxyUrl: this.settings.proxyUrl,
              cookie: this.settings.cookie
            })
            if (hits.length > 0) {
              best = pickBestSearchCandidate(folderName, hits)
              if (best) {
                break
              }
            }
          } catch {
            // continue to fallback keyword
          }
        }

        if (!best) {
          stillUnmatched.push(folderName)
          continue
        }

        const existing = this.rooms.find((r) => r.roomId === best.roomId)
        if (existing) {
          if (existing.outputFolder !== folderPath) {
            existing.outputFolder = folderPath
            changed = true
          }
          const renamed = await this.renameFolderToLatestAnchorName(existing)
          const finalPath = renamed && existing.outputFolder ? existing.outputFolder : folderPath
          if (renamed) {
            changed = true
          }
          result.matched.push({
            folderName: basename(finalPath),
            folderPath: finalPath,
            roomId: existing.roomId,
            anchorName: existing.anchorName,
            matchType: 'online_search'
          })
          continue
        }

        const newRoom: RoomItem = {
          id: randomUUID(),
          roomId: best.roomId,
          rawInput: `https://www.lang.live/main/${best.roomId}`,
          anchorName: best.anchorName,
          avatarUrl: best.avatarUrl,
          bio: best.bio,
          autoMonitor: true,
          outputFolder: folderPath,
          status: best.isLive ? 'idle' : 'offline',
          durationSec: 0,
          fileSizeBytes: 0,
          lastCheckedAt: Date.now()
        }

        await this.renameFolderToLatestAnchorName(newRoom)
        const finalPath = newRoom.outputFolder ?? folderPath

        this.rooms.push(newRoom)
        newlyAddedIds.push(newRoom.id)
        changed = true
        result.added.push({
          folderName: basename(finalPath),
          folderPath: finalPath,
          roomId: newRoom.roomId,
          anchorName: newRoom.anchorName,
          matchType: 'online_search'
        })
      }

      result.unmatchedFolders = stillUnmatched

      for (const id of newlyAddedIds) {
        void this.checkAndRecordRoom(id, false)
      }
    }

    if (changed) {
      await this.store.saveRooms(this.rooms)
      this.emitRooms()
    }

    if (!silentIfEmpty || result.matched.length > 0 || result.added.length > 0) {
      this.log(
        'info',
        'system',
        `已掃描資料夾「${scanDir}」：共 ${result.totalFolders} 個子資料夾，對應 ${result.matched.length} 位既有主播，自動搜尋加入 ${result.added.length} 位新主播`
      )
    }

    return result
  }

  async testWebhook() {
    return this.notifier.sendWebhook(this.settings.webhook, {
      event: 'test',
      title: 'LangLive VOD 測試通知',
      message: '這是一則來自 LangLive VOD 的 Webhook 連線測試訊息。'
    })
  }

  async searchAnchors(keyword: string): Promise<SearchAnchorResult[]> {
    return searchLangLiveAnchors(keyword, {
      proxyUrl: this.settings.proxyUrl,
      cookie: this.settings.cookie
    })
  }

  async addRoom(input: string): Promise<RoomItem> {
    const roomId = parseLangLiveRoomId(input)
    const existing = this.rooms.find((r) => r.roomId === roomId)
    if (existing) {
      throw new Error(`房間 ${roomId}（${existing.anchorName}）已在監控清單中`)
    }

    let anchorName = `主播_${roomId}`
    let avatarUrl: string | undefined
    let bio: string | undefined
    let initialStatus: RoomItem['status'] = 'idle'
    let lastError: string | undefined

    try {
      const info = await fetchLangLiveInfo(roomId, {
        proxyUrl: this.settings.proxyUrl,
        cookie: this.settings.cookie
      })
      anchorName = info.anchorName
      avatarUrl = info.avatarUrl
      bio = info.bio
      initialStatus = info.isLive ? 'idle' : 'offline'
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      this.log('warn', 'monitor', `加入房間 ${roomId} 時查詢失敗：${lastError}`, roomId)
    }

    const room: RoomItem = {
      id: randomUUID(),
      roomId,
      rawInput: input.trim(),
      anchorName,
      avatarUrl,
      bio,
      autoMonitor: true,
      status: initialStatus,
      lastError,
      durationSec: 0,
      fileSizeBytes: 0,
      lastCheckedAt: Date.now()
    }

    this.rooms.unshift(room)
    await this.store.saveRooms(this.rooms)
    this.emitRooms()
    this.log('info', 'monitor', `已新增主播 ${room.anchorName}（房間 ${room.roomId}）`, room.roomId)

    void this.checkAndRecordRoom(room.id, false)
    return { ...room }
  }

  async removeRoom(id: string): Promise<void> {
    const room = this.rooms.find((r) => r.id === id)
    if (!room) {
      return
    }
    await this.stopRecord(id)
    this.rooms = this.rooms.filter((r) => r.id !== id)
    await this.store.saveRooms(this.rooms)
    this.emitRooms()
    this.log('info', 'monitor', `已移除主播 ${room.anchorName}（房間 ${room.roomId}）`, room.roomId)
  }

  async toggleMonitor(id: string, enabled: boolean): Promise<RoomItem> {
    const room = this.requireRoom(id)
    room.autoMonitor = enabled
    await this.store.saveRooms(this.rooms)
    this.emitRooms()
    this.log(
      'info',
      'monitor',
      `${room.anchorName}（${room.roomId}）已${enabled ? '開啟' : '關閉'}自動監控`,
      room.roomId
    )
    if (enabled) {
      void this.checkAndRecordRoom(room.id, false)
    }
    return { ...room }
  }

  async startManualRecord(id: string): Promise<RoomItem> {
    const room = this.requireRoom(id)
    await this.checkAndRecordRoom(room.id, true)
    return { ...room }
  }

  async stopRecord(id: string): Promise<RoomItem> {
    const room = this.requireRoom(id)
    const handle = this.activeHandles.get(room.id)
    if (handle) {
      this.log('info', 'ffmpeg', `正在停止錄製 ${room.anchorName}（${room.roomId}）`, room.roomId)
      await handle.stop()
      this.activeHandles.delete(room.id)
    }
    if (room.status === 'recording') {
      room.status = 'idle'
      this.emitRooms()
    }
    return { ...room }
  }

  private schedulePolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
    }
    const intervalMs = Math.max(10, this.settings.pollIntervalSec) * 1000
    this.pollTimer = setInterval(() => {
      void this.pollCycle()
    }, intervalMs)
  }

  private async pollCycle(): Promise<void> {
    if (this.pollInFlight || this.pausedAll) {
      return
    }
    this.pollInFlight = true
    try {
      const targets = this.rooms.filter(
        (room) =>
          room.autoMonitor &&
          !this.activeHandles.has(room.id) &&
          room.status !== 'recording' &&
          room.status !== 'remuxing'
      )
      for (const room of targets) {
        await this.checkAndRecordRoom(room.id, false)
      }
    } finally {
      this.pollInFlight = false
    }
  }

  private async checkAndRecordRoom(id: string, isManual: boolean): Promise<void> {
    const room = this.rooms.find((r) => r.id === id)
    if (!room) {
      return
    }
    if (this.activeHandles.has(room.id) || room.status === 'recording' || room.status === 'remuxing') {
      return
    }

    await this.refreshHealth()
    if (!this.health.ffmpegAvailable) {
      room.status = 'error'
      room.lastError = this.health.ffmpegError ?? '系統找不到 FFmpeg，請先安裝並加入 PATH 或於設定頁指定路徑'
      this.emitRooms()
      this.log('error', 'ffmpeg', room.lastError, room.roomId)
      return
    }

    if (this.health.diskWarning) {
      const msg = `磁碟剩餘空間不足（目前 ${this.health.freeDiskGb} GB，低於保護閾值 ${this.settings.minDiskSpaceGb} GB），已略過錄製`
      room.status = 'error'
      room.lastError = msg
      this.emitRooms()
      this.log('warn', 'system', msg, room.roomId)
      return
    }

    room.status = 'checking'
    room.lastError = undefined
    this.emitRooms()

    try {
      const info = await fetchLangLiveInfo(room.roomId, {
        proxyUrl: this.settings.proxyUrl,
        cookie: this.settings.cookie
      })
      room.lastCheckedAt = Date.now()

      let profileChanged = false
      if (info.anchorName && info.anchorName !== room.anchorName) {
        room.anchorName = info.anchorName
        profileChanged = true
      }
      if (info.avatarUrl && info.avatarUrl !== room.avatarUrl) {
        room.avatarUrl = info.avatarUrl
        profileChanged = true
      }
      if (info.bio !== undefined && info.bio !== room.bio) {
        room.bio = info.bio
        profileChanged = true
      }
      if (await this.renameFolderToLatestAnchorName(room)) {
        profileChanged = true
      }
      if (profileChanged) {
        await this.store.saveRooms(this.rooms)
      }

      if (!info.isLive || !info.recordUrl) {
        room.status = 'offline'
        room.durationSec = 0
        room.fileSizeBytes = 0
        this.emitRooms()
        if (isManual) {
          this.log('info', 'monitor', `${room.anchorName}（${room.roomId}）目前尚未開播`, room.roomId)
        }
        return
      }

      await this.beginRecording(room, info.recordUrl)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      room.status = 'error'
      room.lastError = msg
      room.lastCheckedAt = Date.now()
      this.emitRooms()
      this.log('error', 'monitor', `檢查 ${room.anchorName}（${room.roomId}）失敗：${msg}`, room.roomId)
    }
  }

  private async beginRecording(room: RoomItem, streamUrl: string): Promise<void> {
    const format = this.settings.format
    const autoRemux = this.settings.autoRemuxToMp4 && format === 'TS'
    const deleteTs = this.settings.deleteTsAfterRemux
    const ffmpegPath = this.settings.ffmpegPath
    const resolvedFolder = await resolveAnchorOutputFolder(
      this.settings.outputDir,
      room.anchorName,
      room.roomId,
      room.outputFolder
    )

    const sessionStartedAt = Date.now()
    const handle = await startFfmpegRecording({
      ffmpegPath,
      streamUrl,
      outputDir: this.settings.outputDir,
      outputFolder: resolvedFolder,
      anchorName: room.anchorName,
      roomId: room.roomId,
      format,
      segmentEnabled: this.settings.segmentEnabled,
      segmentSeconds: this.settings.segmentSeconds,
      proxyUrl: this.settings.proxyUrl,
      onProgress: (durationSec, fileSizeBytes) => {
        room.durationSec = durationSec
        if (fileSizeBytes > 0) {
          room.fileSizeBytes = fileSizeBytes
        }
        this.emitRooms()
      },
      onStderr: (line) => {
        this.log('warn', 'ffmpeg', `[${room.anchorName}] ${line}`, room.roomId)
      },
      onExit: (code, _signal, stoppedManually) => {
        this.activeHandles.delete(room.id)
        const task = this.handleRecordingExit(
          room,
          handle,
          code,
          stoppedManually,
          autoRemux,
          deleteTs,
          ffmpegPath,
          sessionStartedAt
        ).finally(() => {
          this.pendingRemux.delete(task)
        })
        this.pendingRemux.add(task)
      }
    })

    this.activeHandles.set(room.id, handle)
    room.status = 'recording'
    room.currentFile = handle.outputPath
    room.outputFolder = handle.outputFolder
    room.startedAt = Date.now()
    room.durationSec = 0
    room.fileSizeBytes = 0
    room.lastError = undefined
    await this.store.saveRooms(this.rooms)
    this.emitRooms()

    this.log(
      'info',
      'ffmpeg',
      `開始錄製 ${room.anchorName}（${room.roomId}），格式 ${format}，輸出：${handle.outputPath}`,
      room.roomId
    )
    void this.notifier.notify(this.settings, {
      event: 'live_start',
      title: `開播錄製：${room.anchorName}`,
      message: `房間 ${room.roomId} 已開始錄製（${format}）。`,
      roomId: room.roomId,
      anchorName: room.anchorName
    })
  }

  private async handleRecordingExit(
    room: RoomItem,
    handle: RecordingHandle,
    code: number | null,
    stoppedManually: boolean,
    autoRemux: boolean,
    deleteTs: boolean,
    ffmpegPath: string,
    sessionStartedAt: number
  ): Promise<void> {
    const cleanExit = stoppedManually || code === 0 || code === 255

    if (autoRemux) {
      room.status = 'remuxing'
      this.emitRooms()
      try {
        if (handle.isSegmented) {
          const files = await readdir(handle.outputFolder)
          const candidateTs = files.filter((f) => f.toLowerCase().endsWith('.ts'))
          let converted = 0
          for (const tsFile of candidateTs) {
            const fullPath = join(handle.outputFolder, tsFile)
            const fileStat = await stat(fullPath).catch(() => null)
            if (fileStat && fileStat.mtimeMs >= sessionStartedAt - 2000) {
              await remuxTsToMp4(ffmpegPath, fullPath, deleteTs)
              converted += 1
            }
          }
          this.log(
            'info',
            'ffmpeg',
            `${room.anchorName} 分段錄影已完成無損轉檔 MP4（共 ${converted} 段）`,
            room.roomId
          )
        } else if (existsSync(handle.outputPath)) {
          const mp4Path = await remuxTsToMp4(ffmpegPath, handle.outputPath, deleteTs)
          room.currentFile = mp4Path
          this.log('info', 'ffmpeg', `${room.anchorName} 已無損轉檔為 MP4：${mp4Path}`, room.roomId)
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        this.log('error', 'ffmpeg', `${room.anchorName} TS 轉 MP4 失敗：${msg}`, room.roomId)
      }
    }

    if (cleanExit) {
      room.status = 'idle'
      room.lastError = undefined
      this.emitRooms()
      this.log('info', 'ffmpeg', `${room.anchorName}（${room.roomId}）錄製已結束`, room.roomId)
      void this.notifier.notify(this.settings, {
        event: 'record_finish',
        title: `錄製完成：${room.anchorName}`,
        message: `房間 ${room.roomId} 錄製已結束並儲存。`,
        roomId: room.roomId,
        anchorName: room.anchorName
      })
    } else {
      room.status = 'error'
      room.lastError = `FFmpeg 異常中斷（退出碼 ${code ?? -1}）`
      this.emitRooms()
      this.log('error', 'ffmpeg', `${room.anchorName}：${room.lastError}`, room.roomId)
      void this.notifier.notify(this.settings, {
        event: 'record_error',
        title: `錄製異常：${room.anchorName}`,
        message: `房間 ${room.roomId} ${room.lastError}`,
        roomId: room.roomId,
        anchorName: room.anchorName
      })
    }
  }

  private async refreshHealth(): Promise<void> {
    const [ff, freeDiskGb] = await Promise.all([
      checkFfmpeg(this.settings.ffmpegPath),
      getFreeDiskSpaceGb(this.settings.outputDir).catch(() => 0)
    ])
    const diskWarning = !isDiskSpaceSufficient(freeDiskGb, this.settings.minDiskSpaceGb)
    this.health = {
      ffmpegAvailable: ff.available,
      ffmpegVersion: ff.version,
      ffmpegError: ff.error,
      freeDiskGb,
      diskWarning
    }
    this.callbacks.onHealthUpdated({ ...this.health })
  }

  private async enforceDiskGuard(): Promise<void> {
    if (!this.health.diskWarning || this.activeHandles.size === 0) {
      return
    }
    const msg = `磁碟剩餘空間僅剩 ${this.health.freeDiskGb} GB（低於 ${this.settings.minDiskSpaceGb} GB），已自動停止所有進行中的錄製以保護檔案`
    this.log('error', 'system', msg)
    void this.notifier.notify(this.settings, {
      event: 'disk_low',
      title: 'LangLive VOD 磁碟空間不足警告',
      message: msg
    })
    for (const roomId of Array.from(this.activeHandles.keys())) {
      await this.stopRecord(roomId)
    }
  }

  private requireRoom(id: string): RoomItem {
    const room = this.rooms.find((r) => r.id === id)
    if (!room) {
      throw new Error('找不到指定的主播項目')
    }
    return room
  }

  private emitRooms(): void {
    this.callbacks.onRoomsUpdated(this.getRooms())
  }

  private log(level: LogLevel, scope: LogScope, message: string, roomId?: string): void {
    const entry: LogEntry = {
      id: randomUUID(),
      timestamp: Date.now(),
      level,
      scope,
      roomId,
      message
    }
    this.logs.unshift(entry)
    if (this.logs.length > MAX_LOGS) {
      this.logs.length = MAX_LOGS
    }
    this.callbacks.onLogAppended(entry)
    const iso = new Date(entry.timestamp).toISOString()
    void this.store.appendLogLine(`[${iso}] [${level.toUpperCase()}] [${scope}] ${message}`)
  }
}
