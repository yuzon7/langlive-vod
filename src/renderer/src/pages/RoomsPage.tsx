import { useState } from 'react'
import { FolderOpen, Play, Plus, Radio, Square, Trash2 } from 'lucide-react'
import type { RoomItem, RoomStatus } from '../../../shared/types'
import { formatBytes, formatDuration } from '../utils/format'

interface RoomsPageProps {
  rooms: RoomItem[]
  defaultOutputDir: string
  onAddRoom: (input: string) => Promise<void>
  onRemoveRoom: (id: string) => Promise<void>
  onToggleMonitor: (id: string, enabled: boolean) => Promise<void>
  onStartManual: (id: string) => Promise<void>
  onStopRecord: (id: string) => Promise<void>
  onOpenFolder: (path: string) => Promise<void>
}

const STATUS_LABEL: Record<RoomStatus, string> = {
  idle: '待命',
  checking: '檢查開播中',
  offline: '未開播',
  recording: '錄製中',
  remuxing: '無損轉檔 MP4 中',
  error: '異常'
}

export function RoomsPage({
  rooms,
  defaultOutputDir,
  onAddRoom,
  onRemoveRoom,
  onToggleMonitor,
  onStartManual,
  onStopRecord,
  onOpenFolder
}: RoomsPageProps) {
  const [input, setInput] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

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
      <div className="card">
        <div className="card-title">
          <Radio size={17} />
          新增浪Live 主播房間
        </div>
        <form className="row" onSubmit={handleAdd}>
          <input
            className="input"
            type="text"
            placeholder="貼上浪Live 網址（例如 https://www.lang.live/room/123456）或輸入純數字房間 ID"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={submitting}
          />
          <button className="btn btn-primary" type="submit" disabled={submitting}>
            <Plus size={15} />
            {submitting ? '加入中...' : '加入清單'}
          </button>
        </form>
        {errorMsg && (
          <div className="alert alert-error" style={{ marginTop: 10 }}>
            {errorMsg}
          </div>
        )}
      </div>

      {rooms.length === 0 ? (
        <div className="card empty-state">
          尚未新增任何浪Live 主播。請在上方輸入房間網址或 ID，加入後將自動輪詢開播狀態並錄製。
        </div>
      ) : (
        <div className="room-list">
          {rooms.map((room) => {
            const isRecording = room.status === 'recording'
            const isBusy = room.status === 'checking' || room.status === 'remuxing'
            return (
              <div key={room.id} className="room-card">
                <div className="row-between">
                  <div className="row">
                    <span className="room-name">{room.anchorName}</span>
                    <span className={`status-pill status-${room.status}`}>
                      {STATUS_LABEL[room.status]}
                    </span>
                  </div>

                  <div className="row">
                    <label className="toggle-label">
                      <input
                        type="checkbox"
                        checked={room.autoMonitor}
                        onChange={(e) => void onToggleMonitor(room.id, e.target.checked)}
                      />
                      自動監控
                    </label>

                    {isRecording ? (
                      <button
                        className="btn btn-danger"
                        type="button"
                        onClick={() => void onStopRecord(room.id)}
                      >
                        <Square size={14} />
                        停止錄製
                      </button>
                    ) : (
                      <button
                        className="btn btn-primary"
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onStartManual(room.id)}
                      >
                        <Play size={14} />
                        立即錄製
                      </button>
                    )}

                    <button
                      className="btn btn-ghost"
                      type="button"
                      title="開啟錄影資料夾"
                      onClick={() => void onOpenFolder(room.outputFolder || defaultOutputDir)}
                    >
                      <FolderOpen size={14} />
                    </button>

                    <button
                      className="btn btn-ghost"
                      type="button"
                      title="移除此主播"
                      onClick={() => void onRemoveRoom(room.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="room-meta">
                  <span>房間 ID：{room.roomId}</span>
                  <span>錄製時長：{formatDuration(room.durationSec)}</span>
                  <span>檔案大小：{formatBytes(room.fileSizeBytes)}</span>
                  {room.currentFile && <span>目前檔案：{room.currentFile}</span>}
                </div>

                {room.lastError && <div className="alert alert-error">{room.lastError}</div>}
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
