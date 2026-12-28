import { useState } from 'react'
import { FolderOpen, FolderSearch, Play, PlusCircle, Square, Trash2 } from 'lucide-react'
import type { FolderSyncResult, RoomItem, RoomStatus, SystemHealth } from '../../../shared/types'
import { formatBytes, formatDuration } from '../utils/format'

interface RoomsPageProps {
  rooms: RoomItem[]
  health: SystemHealth
  defaultOutputDir: string
  onAddRoom: (input: string) => Promise<void>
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

export function RoomsPage({
  rooms,
  health,
  defaultOutputDir,
  onAddRoom,
  onRemoveRoom,
  onToggleMonitor,
  onStartManual,
  onStopRecord,
  onOpenFolder,
  onPickAndSyncFolders
}: RoomsPageProps) {
  const [input, setInput] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [syncNotice, setSyncNotice] = useState<string | null>(null)

  const handleSyncFolders = async () => {
    setSyncing(true)
    setErrorMsg(null)
    setSyncNotice(null)
    try {
      const result = await onPickAndSyncFolders()
      if (!result) {
        return
      }
      const unmatchedHint =
        result.unmatchedFolders.length > 0
          ? `（另有 ${result.unmatchedFolders.length} 個未配對：${result.unmatchedFolders.slice(0, 3).join('、')}${result.unmatchedFolders.length > 3 ? '…' : ''}）`
          : ''
      setSyncNotice(
        `已掃描「${result.scannedDir}」，自動對應 ${result.matched.length} / ${result.totalFolders} 個主播資料夾${unmatchedHint}`
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setSyncing(false)
    }
  }

  const monitoringCount = rooms.filter((r) => r.autoMonitor).length
  const recordingCount = rooms.filter((r) => r.status === 'recording').length

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    if (!input.trim()) {
      setErrorMsg('請輸入浪Live 直播間網址或純數字房間 ID')
      return
    }
    setSubmitting(true)
    try {
      await onAddRoom(input)
      setInput('')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <section className="hero-row" aria-label="快速新增與系統狀態">
        <div className="panel-card quick-add-card">
          <form className="quick-add-form" onSubmit={handleAdd}>
            <input
              className="input-pill"
              type="text"
              placeholder="輸入浪Live 網址或房間 ID（例：https://www.lang.live/room/123456）"
              aria-label="輸入浪Live 網址或房間 ID"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={submitting}
            />
            <button className="btn btn-primary" type="submit" disabled={submitting}>
              <PlusCircle size={16} />
              {submitting ? '加入中...' : '新增主播'}
            </button>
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

      {rooms.length === 0 ? (
        <div className="panel-card empty-state">
          尚未新增任何浪Live 主播。在上方貼上直播間網址或輸入純數字房間 ID，加入後即可自動偵測開播並錄製。
        </div>
      ) : (
        <section className="room-grid" aria-label="監控主播清單">
          {rooms.map((room) => {
            const isRecording = room.status === 'recording'
            const isBusy = room.status === 'checking' || room.status === 'remuxing'
            const initial = (room.anchorName.trim()[0] || '#').toUpperCase()
            const statusText =
              !room.autoMonitor && (room.status === 'idle' || room.status === 'offline')
                ? '已暫停'
                : STATUS_LABEL[room.status]

            return (
              <article key={room.id} className="room-card">
                <div className="room-head">
                  <div className="room-identity">
                    <div className={`avatar-circle status-${room.status}`}>{initial}</div>
                    <div>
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
