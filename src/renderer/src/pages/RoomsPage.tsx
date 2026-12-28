import { useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  FolderSearch,
  Play,
  PlusCircle,
  Search,
  Square,
  Trash2,
  X
} from 'lucide-react'
import type {
  FolderSyncResult,
  RoomItem,
  RoomStatus,
  SearchAnchorResult,
  SystemHealth
} from '../../../shared/types'
import { formatBytes, formatDuration } from '../utils/format'

interface RoomsPageProps {
  rooms: RoomItem[]
  health: SystemHealth
  defaultOutputDir: string
  onAddRoom: (input: string) => Promise<void>
  onSearchAnchors: (keyword: string) => Promise<SearchAnchorResult[]>
  onRemoveRoom: (id: string) => Promise<void>
  onToggleMonitor: (id: string, enabled: boolean) => Promise<void>
  onStartManual: (id: string) => Promise<void>
  onStopRecord: (id: string) => Promise<void>
  onOpenFolder: (path: string) => Promise<void>
  onPickAndSyncFolders: () => Promise<FolderSyncResult | null>
}

const STATUS_LABEL: Record<RoomStatus, string> = {
  idle: '待機監控',
  checking: '檢查開播中',
  offline: '未開播',
  recording: '錄製中',
  remuxing: '無損轉檔 MP4 中',
  error: '連線異常'
}

function isDirectRoomInput(value: string): boolean {
  const trimmed = value.trim()
  return /^\d+$/.test(trimmed) || /lang\.live/i.test(trimmed)
}

function AvatarBadge({
  name,
  avatarUrl,
  statusClass
}: {
  name: string
  avatarUrl?: string
  statusClass: string
}) {
  const [imgFailed, setImgFailed] = useState(false)
  const initial = (name.trim()[0] || '#').toUpperCase()

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        className={`avatar-circle avatar-img ${statusClass}`}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
      />
    )
  }

  return <div className={`avatar-circle ${statusClass}`}>{initial}</div>
}

function BioDropdown({ bio }: { bio?: string }) {
  const [open, setOpen] = useState(false)
  if (!bio || !bio.trim()) {
    return null
  }
  return (
    <div className="bio-dropdown">
      <button
        type="button"
        className="bio-toggle"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>主播簡介</span>
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {open && <div className="bio-content">{bio}</div>}
    </div>
  )
}

export function RoomsPage({
  rooms,
  health,
  defaultOutputDir,
  onAddRoom,
  onSearchAnchors,
  onRemoveRoom,
  onToggleMonitor,
  onStartManual,
  onStopRecord,
  onOpenFolder,
  onPickAndSyncFolders
}: RoomsPageProps) {
  const [input, setInput] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [searching, setSearching] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [addingRoomId, setAddingRoomId] = useState<string | null>(null)
  const [searchResults, setSearchResults] = useState<SearchAnchorResult[] | null>(null)
  const [lastSearchKeyword, setLastSearchKeyword] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [syncNotice, setSyncNotice] = useState<string | null>(null)

  const monitoringCount = rooms.filter((r) => r.autoMonitor).length
  const recordingCount = rooms.filter((r) => r.status === 'recording').length
  const addedRoomIds = new Set(rooms.map((r) => r.roomId))

  const runSearch = async (raw: string) => {
    const keyword = raw.trim()
    setErrorMsg(null)
    setSyncNotice(null)
    if (!keyword) {
      setErrorMsg('請輸入中文主播名稱、房間 ID 或浪Live 網址')
      return
    }
    setSearching(true)
    try {
      const results = await onSearchAnchors(keyword)
      setSearchResults(results)
      setLastSearchKeyword(keyword)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setSearching(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = input.trim()
    setErrorMsg(null)
    setSyncNotice(null)
    if (!trimmed) {
      setErrorMsg('請輸入中文主播名稱、浪Live 網址或純數字房間 ID')
      return
    }

    // If user typed Chinese name / non-URL text, automatically run online Chinese search!
    if (!isDirectRoomInput(trimmed)) {
      await runSearch(trimmed)
      return
    }

    setSubmitting(true)
    try {
      await onAddRoom(trimmed)
      setInput('')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const handleAddFromSearch = async (item: SearchAnchorResult) => {
    if (addedRoomIds.has(item.roomId)) {
      return
    }
    setAddingRoomId(item.roomId)
    setErrorMsg(null)
    try {
      await onAddRoom(item.roomId)
      setSyncNotice(`已將「${item.anchorName}」加入監控清單`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setAddingRoomId(null)
    }
  }

  const handleSyncFolders = async () => {
    setSyncing(true)
    setErrorMsg(null)
    setSyncNotice(null)
    try {
      const result = await onPickAndSyncFolders()
      if (!result) {
        return
      }
      const parts: string[] = []
      if (result.matched.length > 0) {
        parts.push(`對應 ${result.matched.length} 位既有主播`)
      }
      if (result.added.length > 0) {
        parts.push(`自動搜尋加入 ${result.added.length} 位新主播`)
      }
      if (parts.length === 0) {
        parts.push('未找到可對應的實況主')
      }
      const unmatchedHint =
        result.unmatchedFolders.length > 0
          ? `（另有 ${result.unmatchedFolders.length} 個未找到：${result.unmatchedFolders.slice(0, 3).join('、')}${result.unmatchedFolders.length > 3 ? '…' : ''}）`
          : ''
      setSyncNotice(`已掃描「${result.scannedDir}」：${parts.join('，')}${unmatchedHint}`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setSyncing(false)
    }
  }

  return (
    <>
      <section className="hero-row" aria-label="搜尋、快速新增與系統狀態">
        <div className="panel-card quick-add-card">
          <form className="quick-add-form" onSubmit={handleSubmit}>
            <input
              className="input-pill"
              type="text"
              placeholder="輸入中文主播名稱搜尋，或貼上浪Live 網址／房間 ID"
              aria-label="搜尋浪Live 主播或輸入網址與房間 ID"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={submitting || searching}
            />
            <button
              className="btn btn-primary"
              type="button"
              disabled={searching || submitting}
              onClick={() => void runSearch(input)}
            >
              <Search size={15} />
              {searching ? '搜尋中...' : '搜尋主播'}
            </button>
            {isDirectRoomInput(input) && (
              <button className="btn btn-soft" type="submit" disabled={submitting}>
                <PlusCircle size={15} />
                {submitting ? '加入中...' : '直接加入'}
              </button>
            )}
            <button
              className="btn btn-ghost"
              type="button"
              disabled={syncing}
              title="選擇既有錄影資料夾，依子資料夾名稱自動反推對應主播"
              onClick={() => void handleSyncFolders()}
            >
              <FolderSearch size={15} />
              {syncing ? '掃描中...' : '掃描資料夾對應'}
            </button>
          </form>
          {errorMsg && <div className="alert alert-error">{errorMsg}</div>}
          {syncNotice && <div className="alert alert-success">{syncNotice}</div>}
        </div>

        <div className="metrics-grid">
          <div className="metric-tile">
            <span className="metric-label">監控中</span>
            <span className="metric-value">{monitoringCount} 位</span>
          </div>
          <div className="metric-tile">
            <span className="metric-label">錄製中</span>
            <span className={`metric-value ${recordingCount > 0 ? 'danger' : ''}`}>
              {recordingCount} 路
            </span>
          </div>
          <div className="metric-tile">
            <span className="metric-label">FFmpeg 狀態</span>
            <span className={`metric-value ${health.ffmpegAvailable ? 'ok' : 'danger'}`}>
              {health.ffmpegAvailable ? '就緒' : '缺失'}
            </span>
          </div>
          <div className="metric-tile">
            <span className="metric-label">剩餘磁碟空間</span>
            <span className={`metric-value ${health.diskWarning ? 'warn' : ''}`}>
              {health.freeDiskGb} GB
            </span>
          </div>
        </div>
      </section>

      {searchResults !== null && (
        <section className="panel-card search-panel" aria-label="浪Live 搜尋結果">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <div className="section-title" style={{ marginBottom: 0 }}>
              <Search size={16} />
              「{lastSearchKeyword}」的搜尋結果（共 {searchResults.length} 位）
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setSearchResults(null)}
            >
              <X size={14} />
              關閉搜尋結果
            </button>
          </div>

          {searchResults.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 12px' }}>
              找不到符合「{lastSearchKeyword}」的浪Live 主播，請嘗試換個關鍵字或直接輸入房間 ID。
            </div>
          ) : (
            <div className="search-grid">
              {searchResults.map((item) => {
                const alreadyAdded = addedRoomIds.has(item.roomId)
                const isAdding = addingRoomId === item.roomId
                return (
                  <div key={item.roomId} className="search-card">
                    <div className="room-identity">
                      <AvatarBadge
                        name={item.anchorName}
                        avatarUrl={item.avatarUrl}
                        statusClass={item.isLive ? 'status-recording' : 'status-idle'}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="room-title-row">
                          <span className="room-name">{item.anchorName}</span>
                          <span
                            className={`status-pill ${item.isLive ? 'status-recording' : 'status-offline'}`}
                          >
                            {item.isLive ? '● 直播中' : '未開播'}
                          </span>
                        </div>
                        <div className="room-id-text">
                          房間 ID：{item.roomId}
                          {typeof item.fansCount === 'number' && (
                            <> · 粉絲 {item.fansCount.toLocaleString()}</>
                          )}
                        </div>
                      </div>
                    </div>

                    <BioDropdown bio={item.bio} />

                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      {alreadyAdded ? (
                        <span className="btn btn-added-inert" aria-disabled="true">
                          <Check size={14} />
                          已在監控清單
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={isAdding}
                          onClick={() => void handleAddFromSearch(item)}
                        >
                          <PlusCircle size={14} />
                          {isAdding ? '加入中...' : '加入監控'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}

      {rooms.length === 0 ? (
        <div className="panel-card empty-state">
          尚未新增任何浪Live 主播。在上方輸入中文名稱搜尋，或貼上房間網址／純數字房間 ID 加入即可自動錄製。
        </div>
      ) : (
        <section className="room-grid" aria-label="監控主播清單">
          {rooms.map((room) => {
            const isRecording = room.status === 'recording'
            const isBusy = room.status === 'checking' || room.status === 'remuxing'
            const statusText =
              !room.autoMonitor && (room.status === 'idle' || room.status === 'offline')
                ? '已暫停'
                : STATUS_LABEL[room.status]

            return (
              <article key={room.id} className="room-card">
                <div className="room-head">
                  <div className="room-identity">
                    <AvatarBadge
                      name={room.anchorName}
                      avatarUrl={room.avatarUrl}
                      statusClass={`status-${room.status}`}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div className="room-title-row">
                        <span className="room-name">{room.anchorName}</span>
                        <span className={`status-pill status-${room.status}`}>{statusText}</span>
                      </div>
                      <div className="room-id-text">
                        房間 ID：{room.roomId}
                        {room.outputFolder && (
                          <> · 資料夾：{room.outputFolder.split(/[\\/]/).filter(Boolean).pop()}</>
                        )}
                      </div>
                    </div>
                  </div>

                  <label className="switch-wrap">
                    <span>自動監控</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={room.autoMonitor}
                      aria-label={`${room.anchorName} 自動監控`}
                      className="switch-btn"
                      onClick={() => void onToggleMonitor(room.id, !room.autoMonitor)}
                    >
                      <span className="switch-knob" />
                    </button>
                  </label>
                </div>

                <BioDropdown bio={room.bio} />

                {room.lastError ? (
                  <div className="room-progress-bar is-error">
                    <span>{room.lastError}</span>
                  </div>
                ) : isRecording ? (
                  <div className="room-progress-bar is-recording">
                    <span>本次錄製進度</span>
                    <span className="mono-strong">
                      {formatDuration(room.durationSec)} · {formatBytes(room.fileSizeBytes)}
                    </span>
                  </div>
                ) : (
                  <div className="room-progress-bar">
                    <span>
                      {room.autoMonitor ? '開播即自動啟動錄製' : '自動偵測已暫停，可隨時手動錄製'}
                    </span>
                    <span className="mono-strong">
                      {room.durationSec > 0
                        ? `${formatDuration(room.durationSec)} · ${formatBytes(room.fileSizeBytes)}`
                        : '待機中'}
                    </span>
                  </div>
                )}

                <div className="room-actions">
                  {isRecording ? (
                    <button
                      className="btn btn-danger btn-grow"
                      type="button"
                      onClick={() => void onStopRecord(room.id)}
                    >
                      <Square size={15} />
                      停止錄製
                    </button>
                  ) : (
                    <button
                      className="btn btn-soft btn-grow"
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onStartManual(room.id)}
                    >
                      <Play size={15} />
                      立即錄製
                    </button>
                  )}

                  <button
                    className="btn btn-ghost"
                    type="button"
                    onClick={() => void onOpenFolder(room.outputFolder || defaultOutputDir)}
                  >
                    <FolderOpen size={15} />
                    開啟資料夾
                  </button>

                  <button
                    className="btn btn-icon-danger"
                    type="button"
                    title="移除此主播"
                    onClick={() => void onRemoveRoom(room.id)}
                  >
                    <Trash2 size={15} />
                    移除
                  </button>
                </div>
              </article>
            )
          })}
        </section>
      )}
    </>
  )
}
